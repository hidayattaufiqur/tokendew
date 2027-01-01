using System.Text;
using Tokendew.App;
using Tokendew.Collectors;
using Tokendew.State;

namespace Tokendew.Tests;

public class ParserTests
{
    static T3Limits? Limits(string json) => T3LimitsParser.Parse(Encoding.UTF8.GetBytes(json));

    [Fact]
    public void Limits_are_read_and_account_data_is_skipped()
    {
        var limits = Limits("""
            {"auth":{"email":"a@b.c","usageLimits":{"windows":"decoy"}},"models":[{"x":[1,2]}],
             "usageLimits":{"checkedAt":"2026-12-28T19:12:17.602Z","credentialFingerprint":"private","windows":[
               {"id":"five_hour","kind":"session","label":"Session","windowDurationMins":300,"usedPercent":12,"resetsAt":"2026-12-28T20:30:00.000Z"},
               {"id":"opus","kind":"weekly","label":"Opus weekly","usedPercent":3.5}]},"driver":"claudeAgent"}
            """)!;
        Assert.Equal([new("five_hour", "5 hours", 12, DateTimeOffset.Parse("2026-12-28T20:30:00Z"), 300), new("opus", "Opus weekly", 3.5, null, null)], limits.Windows);
        Assert.Null(limits.UnavailableNote);
        Assert.DoesNotContain("private", limits.ToString());
    }

    [Fact]
    public void An_unavailable_probe_gets_our_own_note()
    {
        var limits = Limits("""{"usageLimits":{"checkedAt":"2026-12-28T19:12:17Z","windows":[],"unavailable":{"reason":"probeFailed","message":"a@b.c failed"}}}""")!;
        Assert.Equal("T3 Code could not read these limits", limits.UnavailableNote);
    }

    [Fact]
    public void A_half_written_file_throws_so_the_last_value_is_kept() =>
        Assert.ThrowsAny<System.Text.Json.JsonException>(() => Limits("""{"usageLimits":{"checkedAt":"2026-12-28T19:1"""));

    [Fact]
    public void Usage_uses_the_newest_entry_and_does_not_count_reasoning_twice()
    {
        static string Entry(string readAt, int output) => $$$"""
            {"key":"k","summary":{"readAt":"{{{readAt}}}","timeZone":"Asia/Jakarta","sinceDay":"2026-11-30","untilDay":"2026-12-29","buckets":[
              {"day":"2026-12-29","provider":"claude","model":"a","totals":{"uncachedInputTokens":1,"cachedInputTokens":20,"cacheCreationTokens":300,"outputTokens":{{{output}}},"reasoningTokens":50},"costUsd":1.5,"records":2},
              {"day":"2026-12-29","provider":"claude","model":"b","totals":{"outputTokens":1},"costUsd":null,"records":1},
              {"day":"2026-12-29","provider":"antigravity","model":"g","totals":{"outputTokens":7},"costUsd":0,"records":1},
              {"day":"2026-12-29","provider":"opencode","model":"d","totals":{"outputTokens":9},"costUsd":0,"records":1}]}}
            """;
        var usage = UsageSummaryParser.Parse(Encoding.UTF8.GetBytes($$"""{"entries":[{{Entry("2026-12-28T10:00:00Z", 9)}},{{Entry("2026-12-28T19:00:00Z", 4000)}}]}"""), DateTimeOffset.Parse("2026-12-28T19:10:00Z"));
        Assert.Equal(new UsageDay(4322, 1.5, 3), usage.Days[(new(2026, 12, 29), "claude")]);
        Assert.Equal(new UsageDay(7, 0, 1), usage.Days[(new(2026, 12, 29), "gemini")]);
        Assert.Equal(2, usage.Days.Count);
    }

    [Fact]
    public void Usage_ignores_entries_of_another_zone_range_or_model_filter()
    {
        static string Entry(string readAt, string zone = "Asia/Jakarta", string since = "2026-11-30", string filter = "") => $$$"""
            {"key":"k","summary":{"readAt":"{{{readAt}}}","timeZone":"{{{zone}}}","sinceDay":"{{{since}}}","untilDay":"2026-12-31",{{{filter}}}"buckets":[]}}
            """;
        static UsageHistory Parse(params string[] entries) =>
            UsageSummaryParser.Parse(Encoding.UTF8.GetBytes($$"""{"entries":[{{string.Join(',', entries)}}]}"""), DateTimeOffset.Parse("2026-12-28T19:10:00Z"));

        string utc = Entry("2026-12-28T19:01:00Z", zone: "UTC", since: "2026-01-01"), filtered = Entry("2026-12-28T19:02:00Z", since: "2026-12-01", filter: """ "modelFilter":{"include":[]},"""),
            tooShort = Entry("2026-12-28T19:03:00Z", since: "2026-12-24"), unknownZone = Entry("2026-12-28T19:04:00Z", zone: "Moon/Base");
        Assert.Equal(new(2026, 11, 30), Parse(utc, Entry("2026-12-28T19:00:00Z"), filtered, tooShort, unknownZone).Since);
        Assert.Equal(new(2026, 12, 23), Parse(tooShort, Entry("2026-12-28T19:00:00Z", since: "2026-12-23")).Since);
        Assert.Throws<System.Text.Json.JsonException>(() => Parse(utc, filtered, tooShort));
    }

    [Fact]
    public void A_vps_snapshot_is_read_defensively()
    {
        var line = """
            {"type":"snapshot","at":1798484565.1,"failing":["quota"],"load":{"cpu":23.4,"cores":4,"memory":[3634,8265],"swap":[1500,2147],"disk":[91,159],"uptimeSeconds":188168},"agents":[{"id":"vps:hermes","host":"laptop","harness":"new","name":"Hermes","title":"See sk-abc123","model":"x/y","activity":"dancing","since":1798484500,"lastActiveAt":null}],
             "crew":[{"name":"Igris","tokens":[[1798484400,1200],[1798485300,30]]},{"name":"Atlas","tokens":null}],
             "commandcode":{"quota":{"generatedAt":1798477213,"plan":"GOAT","windows":[{"id":"five_hour","used":0.07,"total":14,"resetsAt":1798488024},{"id":"month","used":1,"total":null,"resetsAt":null}]},"requests":[[1798484500.5,0.25,1200]]}}
            """;
        var snapshot = Assert.IsType<VpsLine.Snapshot>(VpsLine.Parse(line));
        var agent = Assert.Single(snapshot.Agents);
        Assert.Equal(("vps", "other", "thinking", "See …", "y"), (agent.Host, agent.Harness, agent.Activity, agent.Title, agent.Model));
        Assert.Equal(1798477213, snapshot.Quota!.GeneratedAt.ToUnixTimeSeconds());
        Assert.Null(snapshot.Quota.Windows[1].Total);
        Assert.Equal(0.25, Assert.Single(snapshot.Requests).CostUsd);
        Assert.Equal(["quota"], snapshot.Failing);
        Assert.Equal(new Load(23.4, 4, new(3634, 8265), new(1500, 2147), new(91, 159), 188168), snapshot.Load);
        Assert.Equal(("Igris", 1230L), (snapshot.Crew[0].Name, snapshot.Crew[0].Tokens!.Sum(b => b.Tokens)));
        Assert.Null(snapshot.Crew[1].Tokens);
        Assert.Equal(["9router"], Assert.IsType<VpsLine.Heartbeat>(VpsLine.Parse("""{"type":"heartbeat","at":1,"failing":["9router"],"load":null}""")).Failing);
        Assert.Equal(new Load(null, 1, new(1, 2), null, new(3, 4), 5),
            VpsLine.Parse("""{"type":"heartbeat","at":1,"failing":[],"load":{"cpu":null,"cores":1,"memory":[1,2],"swap":null,"disk":[3,4],"uptimeSeconds":5}}""").Load);
        Assert.ThrowsAny<System.Text.Json.JsonException>(() => VpsLine.Parse("""{"type":"other","failing":[],"load":null}"""));
        Assert.ThrowsAny<System.Text.Json.JsonException>(() => VpsLine.Parse("""{"type":"heartbeat","at":1,"failing":[],"load":{"cpu":1,"cores":1,"memory":[9,8],"swap":null,"disk":[3,4],"uptimeSeconds":5}}"""));
    }

    [Theory]
    [InlineData("Fix the login page", "Fix the login page")]
    [InlineData("Read C:\\Program Files\\Client Corp\\plan.docx now", "Read C:\\Program Files\\Client Corp\\plan.docx now")]
    [InlineData("Fix src/Tokendew/App/WebPane.cs today", "Fix src/Tokendew/App/WebPane.cs today")]
    [InlineData("Mail bob.smith@corp.co.id today", "Mail bob.smith@corp.co.id today")]
    [InlineData("Open https://x.y/z?k=1", "Open https://x.y/z?k=1")]
    [InlineData("Open https://me:Hunter2@box/a?sig=ab%2F1&x=1", "Open https://…@box/a?sig=…&x=1")]
    [InlineData("Call https://fn.site/api?code=abc==", "Call https://fn.site/api?code=…")]
    [InlineData("Clean 2026-12-28-fix-the-login-page-afad047a", "Clean 2026-12-28-fix-the-login-page-afad047a")]
    [InlineData("Fix DOT_PurchRequisitionReportContract2", "Fix DOT_PurchRequisitionReportContract2")]
    [InlineData("Try 9f1aff24ff341a8b3ddeb6e031f6c891ee93d8a8", "Try …")]
    [InlineData("Try q7Rz2LmW9xTc4VbN8kPd3HsY6gJf", "Try …")]
    [InlineData("Rotate AKIAIOSFODNN7EXAMPLE now", "Rotate … now")]
    [InlineData("Try ghp_abc123 and sk-abc", "Try … and …")]
    [InlineData("Login pw=Hunter2!x fails", "Login … fails")]
    [InlineData("Set DB_PASSWORD: Hunter2 here", "Set … here")]
    [InlineData("/goal fix the login page", "/goal fix the login page")]
    [InlineData("Compare A/B and 50/50 splits", "Compare A/B and 50/50 splits")]
    [InlineData("Use sk-proj-abcd1234efgh5678ijkl9012mnop", "Use …")]
    [InlineData("  ", null)]
    public void Titles_lose_only_secrets(string title, string? expected) => Assert.Equal(expected, TitleGuard.Clean(title));

    [Fact(Timeout = 5000)]
    public Task A_huge_title_is_cleaned_at_once() => Task.Run(() => TitleGuard.Clean(new string('x', 20_000)));

    [Theory]
    [InlineData("Read", true, "reading")]
    [InlineData("mcp__claude_ai_Notion__notion-update-page", true, "writing")]
    [InlineData("mcp__claude_ai_Notion__notion-search", false, "searching")]
    [InlineData("mcp__t3-code__delegate_task", true, "delegating")]
    [InlineData("AskUserQuestion", true, "waiting")]
    [InlineData("AskUserQuestion", false, "thinking")]
    [InlineData("shell", true, "running")]
    [InlineData("mystery", true, "thinking")]
    [InlineData(null, true, "thinking")]
    public void Tools_map_to_activities(string? tool, bool running, string expected) => Assert.Equal(expected, ToolActivity.FromName(tool, running));

    [Theory]
    [InlineData("me@pandabox", true)]
    [InlineData("me@10.0.0.4", true)]
    [InlineData("-oProxyCommand=calc@x", false)]
    [InlineData("me@-oProxyCommand", false)]
    [InlineData("me@host other", false)]
    [InlineData("me@host\n", false)]
    [InlineData("host", false)]
    public void Only_plain_user_at_host_is_accepted(string target, bool valid) => Assert.Equal(valid, Settings.IsValidVpsTarget(target));

    [Theory]
    [InlineData("", true)]
    [InlineData("https://pandabox.ts.net", true)]
    [InlineData("https://pandabox.tail1234.ts.net:8446", true)]
    [InlineData("https://pandabox.ts.net:65535", true)]
    [InlineData("https://pandabox.ts.net:65536", false)]
    [InlineData("https://pandabox.ts.net:0", false)]
    [InlineData("http://pandabox.ts.net", false)]
    [InlineData("https://ts.net", false)]
    [InlineData("https://pandabox.ts.net.example.com", false)]
    [InlineData("https://examplets.net", false)]
    [InlineData("https://me@pandabox.ts.net", false)]
    [InlineData("https://example.com/.ts.net", false)]
    [InlineData("https://pandabox.ts.net/panel", false)]
    [InlineData("https://pandabox.ts.net\n", false)]
    public void Only_a_tailnet_address_is_accepted_for_the_phone_page(string address, bool valid)
    {
        Assert.Equal(valid, Settings.IsValidPhoneUrl(address));
        if (valid && address != "") Assert.Equal(address, new Uri(address).GetLeftPart(UriPartial.Authority));
        var message = WebMessage.Parse(System.Text.Json.JsonSerializer.Serialize(new { type = "setSettings", settings = new { phoneUrl = address } }), out _);
        Assert.Equal(valid ? address : null, (message as WebMessage.SetSettings)?.Patch.PhoneUrl);
    }

    [Theory]
    [InlineData("""{"type":"ready"}""", typeof(WebMessage.Ready))]
    [InlineData("""{"type":"setSettings","settings":{"notifyAt":70,"hideTitles":true}}""", typeof(WebMessage.SetSettings))]
    [InlineData("""{"type":"setSettings","settings":{"notifyAt":"70"}}""", null)]
    [InlineData("""{"type":"setSettings","settings":{"notifyAt":70.5}}""", null)]
    [InlineData("""{"type":"setSettings","settings":{"vpsTarget":"-oX=y@z"}}""", null)]
    [InlineData("""{"type":"setSettings","settings":{"farmBounds":{}}}""", null)]
    [InlineData("""{"type":"setSettings"}""", null)]
    [InlineData("""{"type":"launch"}""", null)]
    [InlineData("""["ready"]""", null)]
    [InlineData("nope", null)]
    public void Web_messages_are_validated(string json, Type? expected)
    {
        var message = WebMessage.Parse(json, out var problem);
        Assert.Equal(expected, message?.GetType());
        Assert.Equal(expected is null, problem.Length > 0);
    }
}
