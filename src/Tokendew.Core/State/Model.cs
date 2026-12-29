namespace Tokendew.State;

record LimitWindow(string Id, string Label, double? UsedPercent, DateTimeOffset? ResetsAt, int? DurationMins, double? UsedUsd = null, double? LimitUsd = null);

record Today(long? Tokens, double? CostUsd, int? Requests)
{
    public static readonly Today Unknown = new(null, null, null);
}

record ProviderLimits(string Id, string Name, string Status, string? Note, DateTimeOffset? CheckedAt, bool Estimated, IReadOnlyList<LimitWindow> Windows, Today Today);

record HistoryDay(string Day, long? Claude, long? Gemini, long? Commandcode);

record Agent(string Id, string Host, string Harness, string Name, string? Title, string? Model, string Activity, DateTimeOffset? Since, DateTimeOffset? LastActiveAt);

record CrewMember(string Name, long? Tokens);

record Crew(string Lead, string? Note, bool Estimated, long? Tokens, IReadOnlyList<CrewMember> Members);

record HostLoad(DateTimeOffset At, double? Cpu, int Cores, Space Memory, Space? Swap, Space Disk, long UptimeSeconds, IReadOnlyList<double?> CpuHistory);

record HostStatus(bool Ok, string? Note, DateTimeOffset? SeenAt, string? Name, HostLoad? Load = null);

record HostStatuses(HostStatus Laptop, HostStatus Vps);

record VisibleSettings(string VpsTarget, bool HideTitles, bool PanelPinned, int NotifyAt, bool StartWithWindows, string PhoneUrl = "")
{
    public static bool IsValidNotifyAt(int percent) => percent is >= 1 and <= 100;
}

record FarmState(string Type, DateTimeOffset Now, IReadOnlyList<ProviderLimits> Limits, IReadOnlyList<HistoryDay> History, Crew? Crew, IReadOnlyList<Agent> Agents, HostStatuses Hosts, VisibleSettings Settings);

static class LimitStatus
{
    public const string Ok = "ok", Stale = "stale", Unavailable = "unavailable";
}

static class Hosts
{
    public const string Laptop = "laptop", Vps = "vps";
}

static class Harness
{
    public const string Claude = "claude", OpenCode = "opencode", Antigravity = "antigravity", Hermes = "hermes", Other = "other";
    public static readonly IReadOnlySet<string> All = new HashSet<string> { Claude, OpenCode, Antigravity, Hermes, Other };
}

static class Activity
{
    public const string Thinking = "thinking", Coding = "coding", Running = "running", Reading = "reading", Searching = "searching",
        Writing = "writing", Delegating = "delegating", Waiting = "waiting", Error = "error", Idle = "idle", Sleeping = "sleeping";

    public static readonly IReadOnlySet<string> All = new HashSet<string>
        { Thinking, Coding, Running, Reading, Searching, Writing, Delegating, Waiting, Error, Idle, Sleeping };
}
