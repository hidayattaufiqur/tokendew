using System.Collections.Immutable;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace Tokendew.State;

record ReportedUsageDay(DateOnly Day, string Provider, long Tokens, double CostUsd, int Requests);

record ReportedUsage(DateOnly Since, DateOnly Until, IReadOnlyList<ReportedUsageDay> Days);

record ReportedT3(IReadOnlyList<AgentReading> Agents, IReadOnlyList<string> OpenCodeSessions, bool WriterAlive);

partial record LaptopReport(
    string TimeZone, int NotifyAt, bool HideTitles, T3Limits? Claude, T3Limits? Gemini, ReportedUsage? Usage, ReportedT3? T3, OpenCodeReading? OpenCode,
    ImmutableSortedDictionary<string, Failure> Failures)
{
    const int MaxText = 300;
    const double MaxAmount = 1e15;

    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        RespectNullableAnnotations = true,
        RespectRequiredConstructorParameters = true,
        AllowDuplicateProperties = false,
        NumberHandling = JsonNumberHandling.Strict,
        Converters = { new JsonStringEnumConverter(allowIntegerValues: false) },
    };

    public static LaptopReport From(Readings readings, int notifyAt, bool hideTitles)
    {
        var report = new LaptopReport(
            IanaName(FarmCalendar.Zone), notifyAt, hideTitles, readings.Claude, readings.Gemini,
            readings.Usage is { } usage ? new(usage.Since, usage.Until, [.. usage.Days.Select(d => new ReportedUsageDay(d.Key.Day, d.Key.Provider, d.Value.Tokens, d.Value.CostUsd, d.Value.Requests))]) : null,
            readings.T3 is { } t3 ? new(t3.Agents, [.. t3.OpenCodeSessions], t3.WriterAlive) : null,
            readings.OpenCode, readings.Failures);
        return hideTitles ? report.WithoutTitles() : report;
    }

    public static LaptopReport Parse(ReadOnlySpan<byte> json) =>
        (JsonSerializer.Deserialize<LaptopReport>(json, Json) ?? throw new JsonException("The report is empty")).Checked();

    public byte[] ToJson() => JsonSerializer.SerializeToUtf8Bytes(this, Json);

    public Readings ApplyTo(Readings readings, DateTimeOffset reportedAt) => readings with
    {
        Claude = Claude, Gemini = Gemini, OpenCode = OpenCode, Failures = Failures,
        T3 = T3 is null ? null : new(T3.Agents, T3.OpenCodeSessions.ToHashSet(), T3.WriterAlive),
        Usage = Usage is null ? null : new(Usage.Since, Usage.Until, Usage.Days.ToDictionary(d => (d.Day, d.Provider), d => new UsageDay(d.Tokens, d.CostUsd, d.Requests))),
        LaptopLink = new(reportedAt),
    };

    public LaptopReport Checked()
    {
        Require(ZoneName().IsMatch(TimeZone) && TimeZoneInfo.TryFindSystemTimeZoneById(TimeZone, out _), "timeZone");
        Require(VisibleSettings.IsValidNotifyAt(NotifyAt), "notifyAt");
        foreach (var limits in new[] { Claude, Gemini }.OfType<T3Limits>())
            Require(IsText(limits.UnavailableNote) && limits.Windows.All(IsWindow), "limits");
        if (Usage is not null)
            Require(Usage.Days.All(IsUsageDay) && Usage.Days.DistinctBy(d => (d.Day, d.Provider)).Count() == Usage.Days.Count, "usage");
        if (T3 is not null) Require(T3.Agents.All(IsAgent) && T3.OpenCodeSessions.All(IsName), "t3");
        if (OpenCode is not null) Require(OpenCode.Sessions.All(s => s is not null && IsText(s.RootId) && IsAgent(s.Reading)) && OpenCode.Requests.All(IsRequest), "openCode");
        Require(Failures.All(f => IsName(f.Key) && f.Value is not null && IsText(f.Value.Note)), "failures");
        return this;
    }

    public LaptopReport WithoutTitles() => this with
    {
        T3 = T3 is null ? null : T3 with { Agents = [.. T3.Agents.Select(WithoutTitle)] },
        OpenCode = OpenCode is null ? null : OpenCode with { Sessions = [.. OpenCode.Sessions.Select(s => s with { Reading = WithoutTitle(s.Reading) })] },
    };

    static AgentReading WithoutTitle(AgentReading reading) => reading with { Agent = reading.Agent with { Title = null } };

    static void Require(bool isValid, string part)
    {
        if (!isValid) throw new JsonException($"The report has an invalid {part}");
    }

    // The serializer checks the nulls of properties but not those inside lists, hence "is not null" below.
    static bool IsWindow(LimitWindow window) => window is not null && IsName(window.Id) && IsText(window.Label)
        && IsAmount(window.UsedPercent) && IsAmount(window.DurationMins) && IsAmount(window.UsedUsd) && IsAmount(window.LimitUsd);

    static bool IsUsageDay(ReportedUsageDay day) => day is not null && IsName(day.Provider) && IsAmount(day.Tokens) && IsAmount(day.CostUsd);

    static bool IsRequest(CommandCodeRequest request) => request is not null && IsAmount(request.Tokens) && IsAmount(request.CostUsd);

    static bool IsAgent(AgentReading reading) => reading?.Agent is { Host: Hosts.Laptop } agent && IsName(agent.Id) && IsText(agent.Name) && IsText(agent.Title) && IsText(agent.Model)
        && Harness.All.Contains(agent.Harness) && Activity.All.Contains(agent.Activity);

    static bool IsName(string? text) => text is { Length: > 0 and <= MaxText };

    static bool IsText(string? text) => text is null or { Length: <= MaxText };

    static bool IsAmount(double? amount) => amount is null or (>= -MaxAmount and <= MaxAmount);

    static string IanaName(TimeZoneInfo zone) => zone.HasIanaId ? zone.Id
        : TimeZoneInfo.TryConvertWindowsIdToIanaId(zone.Id, out var name) ? name
        : throw new InvalidOperationException($"The time zone {zone.Id} has no IANA name");

    [GeneratedRegex(@"\A[A-Za-z0-9_+-]{1,40}(/[A-Za-z0-9_+-]{1,40}){0,2}\z")]
    private static partial Regex ZoneName();
}
