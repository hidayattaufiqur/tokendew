namespace Tokendew.State;

record CommandCodeRequest(DateTimeOffset At, double CostUsd, long Tokens);

record QuotaWindow(string Id, double Used, double? Total, DateTimeOffset? ResetsAt);

record Quota(DateTimeOffset GeneratedAt, IReadOnlyList<QuotaWindow> Windows);

record CommandCodeEstimate(string Status, string? Note, DateTimeOffset? CheckedAt, bool Estimated, IReadOnlyList<LimitWindow> Windows);

static class CommandCodeWindows
{
    static readonly TimeSpan StaleAfter = TimeSpan.FromHours(9);

    static readonly (string Id, string Label, TimeSpan Length)[] Kinds =
    [
        ("five_hour", "5 hours", TimeSpan.FromHours(5)),
        ("seven_day", "Weekly", TimeSpan.FromDays(7)),
        ("month", "Monthly", TimeSpan.FromDays(30)),
    ];

    record Live(double? Used, DateTimeOffset? ResetsAt, bool AddedRequests)
    {
        public static readonly Live Unknown = new(null, null, false);
    }

    public static CommandCodeEstimate Compute(Quota? quota, IEnumerable<CommandCodeRequest> requests, DateTimeOffset now, DateTimeOffset? completeUntil)
    {
        if (quota is null) return WithoutSnapshot([.. requests.Where(r => r.At <= now)], now, completeUntil);

        var relevantFrom = quota.Windows.Select(w => w.ResetsAt ?? quota.GeneratedAt).Append(quota.GeneratedAt).Min();
        var past = requests.Where(r => r.At >= relevantFrom && r.At <= now).OrderBy(r => r.At).ToList();

        var (added, unknown) = (false, false);
        var windows = new List<LimitWindow>();
        foreach (var (id, label, length) in Kinds)
        {
            if (quota.Windows.FirstOrDefault(w => w.Id == id) is not { } anchor)
            {
                windows.Add(new(id, label, null, null, Minutes(length)));
                continue;
            }
            var live = id == "month" ? Month(anchor, quota.GeneratedAt, past, now, completeUntil) : Rolling(anchor, quota.GeneratedAt, length, past, now, completeUntil);
            added |= live.AddedRequests;
            unknown |= live == Live.Unknown;
            double? percent = anchor.Total > 0 && live.Used is { } used ? Math.Round(Math.Min(100, used / anchor.Total.Value * 100), 1) : null;
            var minutes = id == "month" && live.ResetsAt is { } end ? Minutes(end - end.AddMonths(-1)) : Minutes(length);
            windows.Add(new(id, label, percent, live.ResetsAt, minutes, live.Used is { } usd ? Math.Round(usd, 4) : null, anchor.Total));
        }

        var reset = unknown ? "; a window past its reset is unknown until the VPS is read again" : "";
        var official = $"Official at {FarmCalendar.Local(quota.GeneratedAt):HH:mm}" + (added ? ", plus live spend since" : "") + reset;
        return now - quota.GeneratedAt > StaleAfter
            ? new(LimitStatus.Stale, $"Last official reading was {(int)(now - quota.GeneratedAt).TotalHours} h ago" + (added ? "; live spend added" : "") + reset, quota.GeneratedAt, added, windows)
            : new(LimitStatus.Ok, official, quota.GeneratedAt, added, windows);
    }

    static Live Rolling(QuotaWindow anchor, DateTimeOffset generatedAt, TimeSpan length, List<CommandCodeRequest> requests, DateTimeOffset now, DateTimeOffset? completeUntil)
    {
        if (anchor.ResetsAt > now || (anchor.ResetsAt is null && anchor.Used > 0))
            return AnchorPlus(anchor, generatedAt, requests);

        var closedAt = anchor.ResetsAt ?? generatedAt;
        foreach (var request in requests)
        {
            if (request.At < closedAt || (anchor.ResetsAt is null && request.At == generatedAt)) continue;
            var end = request.At + length;
            if (end > now) return request.At <= completeUntil ? new(CostFrom(requests, request.At), end, true) : Live.Unknown;
            closedAt = end;
        }
        return completeUntil >= now ? new(0, null, false) : Live.Unknown;
    }

    static Live Month(QuotaWindow anchor, DateTimeOffset generatedAt, List<CommandCodeRequest> requests, DateTimeOffset now, DateTimeOffset? completeUntil)
    {
        if (anchor.ResetsAt is not { } firstReset || firstReset > now) return AnchorPlus(anchor, generatedAt, requests);
        var months = 1;
        while (firstReset.AddMonths(months) <= now) months++;
        var start = firstReset.AddMonths(months - 1);
        return start <= completeUntil ? new(CostFrom(requests, start), firstReset.AddMonths(months), requests.Any(r => r.At >= start)) : Live.Unknown;
    }

    static Live AnchorPlus(QuotaWindow anchor, DateTimeOffset generatedAt, List<CommandCodeRequest> requests)
    {
        var after = requests.Where(r => r.At > generatedAt).ToList();
        return new(anchor.Used + after.Sum(r => r.CostUsd), anchor.ResetsAt, after.Count > 0);
    }

    static CommandCodeEstimate WithoutSnapshot(List<CommandCodeRequest> requests, DateTimeOffset now, DateTimeOffset? completeUntil) =>
        new(LimitStatus.Unavailable, "No official Command Code reading yet, spend is from request history", null, requests.Count > 0,
            [.. Kinds.Select(k => new LimitWindow(k.Id, k.Label, null, null, Minutes(k.Length),
                requests.Count == 0 || !(now - k.Length < completeUntil) ? null : Math.Round(CostFrom(requests, now - k.Length), 4), null))]);

    static double CostFrom(List<CommandCodeRequest> requests, DateTimeOffset start) => requests.Where(r => r.At >= start).Sum(r => r.CostUsd);

    static int Minutes(TimeSpan span) => (int)Math.Round(span.TotalMinutes);
}
