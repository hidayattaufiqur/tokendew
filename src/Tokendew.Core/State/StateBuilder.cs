namespace Tokendew.State;

static class StateBuilder
{
    static readonly TimeSpan LimitsStaleAfter = TimeSpan.FromMinutes(30);
    static readonly TimeSpan IdleFor = TimeSpan.FromMinutes(10);
    static readonly TimeSpan SleepersFrom = TimeSpan.FromDays(7);
    static readonly TimeSpan BusyLimit = TimeSpan.FromMinutes(30);
    static readonly TimeSpan FailureGrace = TimeSpan.FromSeconds(30);
    static readonly TimeSpan LoadStaleAfter = TimeSpan.FromSeconds(15);
    const string LaptopNeverSeen = "The laptop has not reported yet";
    const int SleepersPerHarness = 3;
    const int LoadSteps = 60, LoadStepSeconds = 10;
    public const int HistoryDays = 7;

    public static FarmState Build(Readings readings, VisibleSettings settings, DateTimeOffset now)
    {
        var requests = (readings.OpenCode?.Requests ?? []).Concat(readings.Vps.Requests).Where(r => r.At <= now).ToList();
        var commandCodeDays = requests.Where(r => r.At > now.AddDays(-HistoryDays)).GroupBy(r => FarmCalendar.DayOf(r.At))
            .ToDictionary(g => g.Key, g => new UsageDay(g.Sum(r => r.Tokens), Math.Round(g.Sum(r => r.CostUsd), 4), g.Count()));
        var completeUntil = readings.Vps.SpendIsComplete ? now : readings.Vps.SpendCompleteAt;
        var usage = UsageSeen(readings);
        var commandCodeUntil = completeUntil is { } until ? FarmCalendar.DayOf(until) : (DateOnly?)null;

        return new("state", now,
            [
                FromT3("claude", "Claude", readings.Claude, usage, readings, now),
                FromT3("gemini", "Gemini", readings.Gemini, usage, readings, now),
                CommandCode(readings, requests, FarmCalendar.DayOf(now) <= commandCodeUntil ? commandCodeDays.GetValueOrDefault(FarmCalendar.DayOf(now), new(0, 0, 0)) : null, completeUntil, now),
            ],
            History(usage, commandCodeDays, commandCodeUntil, now),
            CrewToday(readings.Vps, now),
            Agents(readings, settings.HideTitles, now),
            new(LaptopStatus(readings, now) with { Load = LoadOf(readings, Hosts.Laptop, now) },
                VpsStatus(readings.Vps, settings.VpsTarget) with { Load = LoadOf(readings, Hosts.Vps, now) }),
            settings);
    }

    static ProviderLimits FromT3(string id, string name, T3Limits? limits, UsageHistory? usage, Readings readings, DateTimeOffset now)
    {
        var today = usage?.Until >= FarmCalendar.DayOf(now)
            ? AsToday(usage.Days.GetValueOrDefault((FarmCalendar.DayOf(now), id), new(0, 0, 0)))
            : Today.Unknown;
        if (limits is null)
            return new(id, name, LimitStatus.Unavailable, readings.Failures.GetValueOrDefault(id)?.Note ?? (IsNeverSeen(readings.LaptopLink) ? LaptopNeverSeen : "T3 Code has not saved these limits yet"), null, false, [], today);
        if (limits.Windows.Count == 0)
            return new(id, name, LimitStatus.Unavailable, limits.UnavailableNote ?? "No limits reported", limits.CheckedAt, false, [], today);

        var windows = limits.Windows.Select(w => w.ResetsAt <= now ? w with { UsedPercent = null, ResetsAt = null } : w).ToList();
        var age = now - limits.CheckedAt;
        var note = age > LimitsStaleAfter ? $"Last read {Ago(age)} ago, {(readings.LaptopLink?.IsAsleep(now) == true ? "the laptop is asleep" : "T3 Code may not be running")}"
            : limits.UnavailableNote ?? (limits.Windows.Any(w => w.ResetsAt <= now) ? "A window has just reset, waiting for a new reading" : null);
        var stale = age > LimitsStaleAfter || limits.UnavailableNote is not null;
        return new(id, name, stale ? LimitStatus.Stale : LimitStatus.Ok, note, limits.CheckedAt, false, windows, today);
    }

    static ProviderLimits CommandCode(Readings readings, List<CommandCodeRequest> requests, UsageDay? today, DateTimeOffset? completeUntil, DateTimeOffset now)
    {
        var vps = readings.Vps;
        var estimate = CommandCodeWindows.Compute(vps.Quota, requests, now, completeUntil);
        var note = vps.SeenAt is null ? "VPS not reached yet"
            : vps.SpendIsComplete ? estimate.Note
            : $"{estimate.Note}. {(vps.Connected ? "Part of the VPS spend is not readable" : "VPS offline, its newer spend is missing")}";
        if (IsNeverSeen(readings.LaptopLink)) note += ". Laptop spend is not known yet";
        else if (readings.LaptopLink is { ReportedAt: { } at } link && link.IsAsleep(now)) note += $". Laptop spend is counted until its last report {Ago(now - at)} ago";
        return new("commandcode", "Command Code", estimate.Status, note, estimate.CheckedAt, estimate.Estimated, estimate.Windows, AsToday(today));
    }

    static UsageHistory? UsageSeen(Readings readings) =>
        readings is { Usage: { } usage, LaptopLink.ReportedAt: { } at } && usage.Until > FarmCalendar.DayOf(at) ? usage with { Until = FarmCalendar.DayOf(at) } : readings.Usage;

    static bool IsNeverSeen(LaptopLink? link) => link is { ReportedAt: null };

    static Today AsToday(UsageDay? day) => day is null ? Today.Unknown : new(day.Tokens, Math.Round(day.CostUsd, 4), day.Requests);

    static List<HistoryDay> History(UsageHistory? usage, Dictionary<DateOnly, UsageDay> commandCode, DateOnly? commandCodeUntil, DateTimeOffset now)
    {
        var today = FarmCalendar.DayOf(now);
        long? FromUsage(DateOnly day, string provider) =>
            usage is null || day < usage.Since || day > usage.Until ? null : usage.Days.GetValueOrDefault((day, provider))?.Tokens ?? 0;
        return [.. Enumerable.Range(0, HistoryDays).Select(i => today.AddDays(i - HistoryDays + 1)).Select(day => new HistoryDay(
            FarmCalendar.Key(day), FromUsage(day, "claude"), FromUsage(day, "gemini"),
            day <= commandCodeUntil ? commandCode.GetValueOrDefault(day)?.Tokens ?? 0 : null))];
    }

    static Crew? CrewToday(VpsReading vps, DateTimeOffset now)
    {
        if (vps.Crew.Count == 0 || vps.SeenAt is not { } seenAt) return null;
        var today = FarmCalendar.DayOf(now);
        var sawToday = vps.Connected || FarmCalendar.DayOf(seenAt) == today;
        var members = vps.Crew
            .Select(m => new CrewMember(m.Name, sawToday ? m.Tokens?.Where(b => FarmCalendar.DayOf(b.At) == today).Sum(b => b.Tokens) : null))
            .OrderByDescending(m => m.Tokens ?? -1).ToList();
        var unread = members.Where(m => m.Tokens is null).Select(m => m.Name).ToList();
        var missing = sawToday && unread.Count > 0 ? $"not readable: {string.Join(", ", unread)}" : null;
        var note = vps.Connected ? missing : $"VPS offline, {missing ?? "newer tokens are missing"}";
        return new(vps.Crew[0].Name, note, true, unread.Count == members.Count ? null : members.Sum(m => m.Tokens ?? 0), members);
    }

    static List<Agent> Agents(Readings readings, bool hideTitles, DateTimeOffset now)
    {
        var t3 = readings.T3;
        var isAsleep = readings.LaptopLink?.IsAsleep(now) == true;
        var ownSessions = (readings.OpenCode?.Sessions ?? [])
            .Where(s => s.RootId is null || t3?.OpenCodeSessions.Contains(s.RootId) != true)
            .Select(s => IsFailing(Sources.OpenCode) || now - s.Reading.Agent.LastActiveAt >= BusyLimit ? s with { Reading = EndIfActive(s.Reading) } : s)
            .Where(s => !s.OnlyWhileActive || s.Reading.Phase == AgentPhase.Active)
            .Select(s => s.Reading);
        var laptop = (t3?.Agents ?? []).Select(a => IsFailing(Sources.T3Agents) || !t3!.WriterAlive ? EndIfActive(a) : a)
            .Concat(ownSessions).ToList();

        bool IsFailing(string source) => isAsleep || readings.Failures.TryGetValue(source, out var failure) && now - failure.Since > FailureGrace;

        bool IsRecent(AgentReading a) => !isAsleep && now - a.Agent.LastActiveAt < IdleFor;

        var active = laptop.Where(a => a.Phase == AgentPhase.Active).Select(a => a.Agent);
        var ended = laptop.Where(a => a.Phase != AgentPhase.Active && now - a.Agent.LastActiveAt < SleepersFrom).OrderByDescending(a => a.Agent.LastActiveAt).ToList();
        var recent = ended.Where(IsRecent)
            .Select(a => a.Agent with { Activity = a.Phase == AgentPhase.Failed ? Activity.Error : Activity.Idle });
        var sleeping = ended.Where(a => !IsRecent(a))
            .GroupBy(a => a.Agent.Harness).SelectMany(g => g.Take(SleepersPerHarness))
            .Select(a => a.Agent with { Activity = Activity.Sleeping });
        var vps = readings.Vps.Agents.Select(a => readings.Vps.Connected ? a : a with { Activity = Activity.Sleeping });

        return [.. active.Concat(recent).Concat(sleeping).Concat(vps).DistinctBy(a => a.Id).Select(a => hideTitles ? a with { Title = null } : a)];
    }

    static AgentReading EndIfActive(AgentReading reading) => reading.Phase != AgentPhase.Active ? reading
        : new(reading.Agent with { Since = reading.Agent.LastActiveAt }, AgentPhase.Ended);

    static HostStatus LaptopStatus(Readings readings, DateTimeOffset now)
    {
        if (IsNeverSeen(readings.LaptopLink)) return new(false, LaptopNeverSeen, null, null);
        if (readings.LaptopLink?.IsAsleep(now) == true) return new(false, "The laptop is asleep or offline", readings.LaptopLink.ReportedAt, null);
        var note = readings.Failures.Count == 0 ? null : string.Join(". ", readings.Failures.Values.Select(f => f.Note).Distinct());
        return new(!readings.Failures.ContainsKey(Sources.T3Agents), note, readings.LaptopLink?.ReportedAt ?? now, null);
    }

    static HostStatus VpsStatus(VpsReading vps, string target) =>
        new(vps.Connected, vps.Note, vps.SeenAt, target.Contains('@') ? target[(target.IndexOf('@') + 1)..] : null);

    static HostLoad? LoadOf(Readings readings, string host, DateTimeOffset now)
    {
        if (readings.Loads.GetValueOrDefault(host) is not [.., var (at, load)] samples || now - at > LoadStaleAfter) return null;
        var averages = samples.Where(s => s.Load.Cpu is not null).GroupBy(s => StepOf(s.At))
            .ToDictionary(g => g.Key, g => (double?)Math.Round(g.Average(s => s.Load.Cpu!.Value), 1));
        return new(at, load.Cpu, load.Cores, load.Memory, load.Swap, load.Disk, load.UptimeSeconds,
            [.. Enumerable.Range(1 - LoadSteps, LoadSteps).Select(i => averages.GetValueOrDefault(StepOf(at) + i))]);
    }

    static long StepOf(DateTimeOffset time) => time.ToUnixTimeSeconds() / LoadStepSeconds;

    static string Ago(TimeSpan age) => age.TotalMinutes < 120 ? $"{(int)age.TotalMinutes} min" : $"{(int)age.TotalHours} h";
}

static class Sources
{
    public const string Claude = "claude", Gemini = "gemini", Usage = "usage", T3Agents = "t3-agents", OpenCode = "opencode", Load = "load";
}
