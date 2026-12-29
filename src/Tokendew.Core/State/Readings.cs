using System.Collections.Immutable;

namespace Tokendew.State;

record T3Limits(DateTimeOffset CheckedAt, IReadOnlyList<LimitWindow> Windows, string? UnavailableNote);

record UsageDay(long Tokens, double CostUsd, int Requests);

record UsageHistory(DateOnly Since, DateOnly Until, IReadOnlyDictionary<(DateOnly Day, string Provider), UsageDay> Days);

enum AgentPhase { Active, Ended, Failed }

record AgentReading(Agent Agent, AgentPhase Phase);

record T3Agents(IReadOnlyList<AgentReading> Agents, IReadOnlySet<string> OpenCodeSessions, bool WriterAlive);

record OpenCodeSession(string? RootId, AgentReading Reading, bool OnlyWhileActive = false);

record OpenCodeReading(IReadOnlyList<OpenCodeSession> Sessions, IReadOnlyList<CommandCodeRequest> Requests);

record TokenBucket(DateTimeOffset At, long Tokens);

record CrewReading(string Name, IReadOnlyList<TokenBucket>? Tokens);

record VpsReading(bool Connected, string? Note, DateTimeOffset? SeenAt, DateTimeOffset? SpendCompleteAt, IReadOnlyList<Agent> Agents, Quota? Quota, IReadOnlyList<CommandCodeRequest> Requests)
{
    public static readonly VpsReading Connecting = new(false, "Connecting to the VPS", null, null, [], null, []);

    public IReadOnlyList<CrewReading> Crew { get; init; } = [];

    public bool SpendIsComplete => Connected && SpendCompleteAt is not null && SpendCompleteAt == SeenAt;
}

record Failure(string Note, DateTimeOffset Since);

record LaptopLink(DateTimeOffset? ReportedAt)
{
    static readonly TimeSpan SilentAfter = TimeSpan.FromSeconds(90);

    public bool IsAsleep(DateTimeOffset now) => !(now - ReportedAt < SilentAfter);
}

record Readings
{
    public T3Limits? Claude { get; init; }
    public T3Limits? Gemini { get; init; }
    public UsageHistory? Usage { get; init; }
    public T3Agents? T3 { get; init; }
    public OpenCodeReading? OpenCode { get; init; }
    public VpsReading Vps { get; init; } = VpsReading.Connecting;
    public LaptopLink? LaptopLink { get; init; }
    public ImmutableSortedDictionary<string, Failure> Failures { get; init; } = ImmutableSortedDictionary<string, Failure>.Empty;
    public ImmutableDictionary<string, IReadOnlyList<LoadSample>> Loads { get; init; } = ImmutableDictionary<string, IReadOnlyList<LoadSample>>.Empty;

    public Readings WithLoad(string host, Load load, DateTimeOffset at) => this with
    {
        Loads = Loads.SetItem(host, [.. Loads.GetValueOrDefault(host, []).Where(s => s.At > at - LoadSample.KeptFor), new(at, load)]),
    };
}

sealed class ReadingStore
{
    readonly Lock gate = new();
    Readings current = new();

    public event Action? Changed;

    public Readings Current { get { lock (gate) return current; } }

    public void Update(Func<Readings, Readings> change)
    {
        lock (gate)
        {
            var next = change(current);
            if (ReferenceEquals(next, current)) return;
            current = next;
        }
        Changed?.Invoke();
    }

    public void Fail(string source, string note) =>
        Update(r => r.Failures.ContainsKey(source) ? r : r with { Failures = r.Failures.Add(source, new(note, DateTimeOffset.UtcNow)) });

    public void Recover(string source) =>
        Update(r => r.Failures.ContainsKey(source) ? r with { Failures = r.Failures.Remove(source) } : r);
}
