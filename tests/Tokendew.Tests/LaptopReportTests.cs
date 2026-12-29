using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Tokendew.State;

namespace Tokendew.Tests;

public class LaptopReportTests
{
    internal const string SecretTitle = "Invoice for a private client";
    static readonly DateTimeOffset Now = DateTimeOffset.Parse("2026-12-28T19:10:00Z");
    static readonly VisibleSettings Visible = new("me@pandabox", false, false, 80, false);

    static AgentReading Reading(string id, int minutesAgo, AgentPhase phase, string harness = Harness.Claude) =>
        new(new(id, Hosts.Laptop, harness, "Claude", SecretTitle, "opus", Activity.Coding, Now, Now.AddMinutes(-minutesAgo)), phase);

    internal static Readings Laptop() => new()
    {
        Claude = new(Now.AddMinutes(-2), [new("five_hour", "5 hours", 12.5, Now.AddHours(1), 300)], null),
        Gemini = new(Now, [], "T3 Code could not read these limits"),
        Usage = new(new(2026, 12, 1), new(2026, 12, 31), new Dictionary<(DateOnly, string), UsageDay> { [(new(2026, 12, 29), "claude")] = new(1000, 1.5, 3), [(new(2026, 12, 28), "gemini")] = new(7, 0, 1) }),
        T3 = new([Reading("run", 0, AgentPhase.Active), Reading("done", 5, AgentPhase.Ended), Reading("broke", 6, AgentPhase.Failed)], new HashSet<string> { "ses_t3" }, true),
        OpenCode = new([new("own", Reading("own", 1, AgentPhase.Active, Harness.OpenCode)), new(null, Reading("helper", 1, AgentPhase.Active, Harness.OpenCode), true)], [new(Now.AddMinutes(-3), 0.25, 1200)]),
        Failures = new Readings().Failures.Add(Sources.Usage, new("Broken", Now)),
    };

    static LaptopReport Report() => LaptopReport.From(Laptop(), 70, true);

    static FarmState Seen(DateTimeOffset now, DateTimeOffset reportedAt) =>
        StateBuilder.Build(LaptopReport.Parse(Report().ToJson()).ApplyTo(new() { Vps = new(true, null, now, now, [], null, []) }, reportedAt), Visible, now);

    [Fact]
    public void A_report_builds_the_state_of_the_laptop_without_the_titles()
    {
        var report = LaptopReport.Parse(Report().ToJson());
        Assert.Equal(("Asia/Jakarta", 70, true), (report.TimeZone, report.NotifyAt, report.HideTitles));

        var onLaptop = StateBuilder.Build(Laptop(), Visible, Now);
        var onServer = StateBuilder.Build(report.ApplyTo(new(), Now), Visible, Now);
        var withoutTitles = onLaptop with { Agents = [.. onLaptop.Agents.Select(a => a with { Title = null })] };
        Assert.Equal(StateJson.Serialize(withoutTitles), StateJson.Serialize(onServer));
        Assert.Equal(5, onServer.Agents.Count);
        Assert.Equal(1000, onServer.History[^1].Claude);
    }

    [Fact]
    public void No_title_leaves_the_laptop_and_none_is_taken_in()
    {
        var json = Encoding.UTF8.GetString(Report().ToJson());
        Assert.DoesNotContain("Invoice", json);
        Assert.Equal(5, json.Split("\"title\":null").Length - 1);

        var report = LaptopReport.Parse(Encoding.UTF8.GetBytes(json.Replace("\"title\":null", $"\"title\":\"{SecretTitle}\"")));
        Assert.All(report.T3!.Agents.Concat(report.OpenCode!.Sessions.Select(s => s.Reading)), r => Assert.Null(r.Agent.Title));
    }

    [Fact]
    public void An_empty_report_is_valid() => Assert.Null(LaptopReport.Parse(LaptopReport.From(new(), 80, false).ToJson()).Claude);

    static void ReplaceAt(JsonNode root, string path, string value)
    {
        var steps = path.Split('.');
        var parent = steps[..^1].Aggregate(root, (node, step) => int.TryParse(step, out var i) ? node[i]! : node[step]!);
        if (int.TryParse(steps[^1], out var index)) parent[index] = JsonNode.Parse(value);
        else parent[steps[^1]] = JsonNode.Parse(value);
    }

    [Theory]
    [InlineData("timeZone", "\"Moon/Base\"")]
    [InlineData("timeZone", "\"../../dev/zero\"")]
    [InlineData("timeZone", "null")]
    [InlineData("notifyAt", "0")]
    [InlineData("notifyAt", "\"80\"")]
    [InlineData("failures", "null")]
    [InlineData("failures.usage", "null")]
    [InlineData("claude.windows", "null")]
    [InlineData("claude.windows.0", "null")]
    [InlineData("claude.windows.0.usedPercent", "1e300")]
    [InlineData("claude.checkedAt", "\"yesterday\"")]
    [InlineData("usage.days.0", "null")]
    [InlineData("usage.days.0.tokens", "9000000000000000000")]
    [InlineData("usage.days.0", """{"day":"2026-12-28","provider":"gemini","tokens":1,"costUsd":0,"requests":1}""")]
    [InlineData("t3.agents.0", "null")]
    [InlineData("t3.agents.0.agent", "null")]
    [InlineData("t3.agents.0.phase", "7")]
    [InlineData("t3.agents.0.agent.host", "\"vps\"")]
    [InlineData("t3.agents.0.agent.harness", "\"new\"")]
    [InlineData("t3.agents.0.agent.activity", "\"dancing\"")]
    [InlineData("t3.openCodeSessions.0", "null")]
    [InlineData("openCode.sessions.0", "null")]
    [InlineData("openCode.requests.0", "null")]
    [InlineData("openCode.requests.0.costUsd", "1e300")]
    public void One_invalid_part_rejects_the_whole_report(string path, string value)
    {
        var root = JsonNode.Parse(Report().ToJson())!;
        ReplaceAt(root, path, value);
        Assert.ThrowsAny<JsonException>(() => LaptopReport.Parse(Encoding.UTF8.GetBytes(root.ToJsonString())));
    }

    [Theory]
    [InlineData("null")]
    [InlineData("{}")]
    [InlineData("[]")]
    [InlineData("")]
    public void Something_else_is_not_a_report(string json) => Assert.ThrowsAny<JsonException>(() => LaptopReport.Parse(Encoding.UTF8.GetBytes(json)));

    [Fact]
    public void Ninety_seconds_without_a_report_mean_that_the_laptop_sleeps()
    {
        var awake = Seen(Now.AddSeconds(89), Now);
        Assert.Equal(new HostStatus(true, "Broken", Now, null), awake.Hosts.Laptop);
        Assert.Contains(awake.Agents, a => a.Activity == Activity.Coding);

        var asleep = Seen(Now.AddSeconds(90), Now);
        Assert.Equal(new HostStatus(false, "The laptop is asleep or offline", Now, null), asleep.Hosts.Laptop);
        Assert.Equal(["broke", "done", "own", "run"], asleep.Agents.Select(a => a.Id).Order());
        Assert.All(asleep.Agents, a => Assert.Equal(Activity.Sleeping, a.Activity));
        Assert.Equal(("ok", 12.5), (asleep.Limits[0].Status, asleep.Limits[0].Windows[0].UsedPercent));

        var later = Seen(Now.AddMinutes(40), Now).Limits[0];
        Assert.Equal(("stale", 12.5), (later.Status, later.Windows[0].UsedPercent));
        Assert.Contains("the laptop is asleep", later.Note);
    }

    [Fact]
    public void Days_after_the_last_report_are_unknown()
    {
        var state = Seen(Now.AddDays(1), Now);
        Assert.Equal(Today.Unknown, state.Limits[0].Today);
        Assert.Equal((1000L, null), (state.History[^2].Claude, state.History[^1].Claude));
    }

    [Fact]
    public void A_laptop_that_never_reported_is_unknown_and_not_zero()
    {
        var state = StateBuilder.Build(new() { LaptopLink = new(null), Vps = new(true, null, Now, Now, [], null, [new(Now, 1, 10)]) }, Visible, Now);
        Assert.Equal(new HostStatus(false, "The laptop has not reported yet", null, null), state.Hosts.Laptop);
        Assert.All(state.Limits.Take(2), l => Assert.Equal(("unavailable", "The laptop has not reported yet", Today.Unknown), (l.Status, l.Note, l.Today)));
        Assert.All(state.History, d => Assert.Null(d.Claude));
        Assert.Equal(10, state.Limits[2].Today.Tokens);
        Assert.EndsWith("Laptop spend is not known yet", state.Limits[2].Note);
    }

    [Fact]
    public void The_spend_note_tells_until_when_a_sleeping_laptop_is_counted()
    {
        string Note(int minutes) => StateBuilder.Build(new() { LaptopLink = new(Now.AddMinutes(-minutes)), Vps = new(true, null, Now, Now, [], null, [new(Now, 1, 10)]) }, Visible, Now).Limits[2].Note!;
        Assert.DoesNotContain("Laptop spend", Note(1));
        Assert.EndsWith(". Laptop spend is counted until its last report 40 min ago", Note(40));
    }
}
