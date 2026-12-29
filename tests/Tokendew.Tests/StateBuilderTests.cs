using System.Text.Json;
using Tokendew.App;
using Tokendew.State;

namespace Tokendew.Tests;

public class StateBuilderTests
{
    static readonly DateTimeOffset Now = DateTimeOffset.Parse("2026-12-28T19:10:00Z");
    static readonly VisibleSettings Visible = new("me@box", false, false, 80, false);

    static T3Limits Limits(int minutesOld, double used = 10, int resetsInMinutes = 60) =>
        new(Now.AddMinutes(-minutesOld), [new("five_hour", "5 hours", used, Now.AddMinutes(resetsInMinutes), 300)], null);

    static AgentReading Reading(string id, int minutesAgo, AgentPhase phase, string harness = "claude") =>
        new(new(id, "laptop", harness, "Claude", "Title", null, "coding", Now, Now.AddMinutes(-minutesAgo)), phase);

    static FarmState Build(Readings readings, VisibleSettings? settings = null) => StateBuilder.Build(readings, settings ?? Visible, Now);

    [Fact]
    public void Limits_turn_stale_after_half_an_hour()
    {
        Assert.Equal("ok", Build(new() { Claude = Limits(29) }).Limits[0].Status);
        var stale = Build(new() { Claude = Limits(45) }).Limits[0];
        Assert.Equal("stale", stale.Status);
        Assert.Contains("45 min", stale.Note);
        Assert.Equal(10, stale.Windows[0].UsedPercent);
    }

    [Fact]
    public void A_window_past_its_reset_is_unknown()
    {
        var claude = Build(new() { Claude = Limits(5, resetsInMinutes: -1) }).Limits[0];
        Assert.Null(claude.Windows[0].UsedPercent);
        Assert.NotNull(claude.Note);
    }

    [Fact]
    public void Nothing_read_means_unavailable_and_null_not_zero()
    {
        var state = Build(new());
        Assert.All(state.Limits, l => { Assert.Equal("unavailable", l.Status); Assert.NotNull(l.Note); Assert.Null(l.Today.Tokens); });
        Assert.Equal(7, state.History.Count);
        Assert.Equal("2026-12-29", state.History[^1].Day);
        Assert.All(state.History, d => Assert.Null(d.Claude));
    }

    [Fact]
    public void Ended_agents_are_idle_then_sleep_three_per_harness()
    {
        var agents = Build(new()
        {
            T3 = new([Reading("run", 60, AgentPhase.Active), Reading("done", 9, AgentPhase.Ended), Reading("broke", 2, AgentPhase.Failed), Reading("s1", 11, AgentPhase.Failed),
                Reading("s2", 30, AgentPhase.Ended), Reading("s3", 40, AgentPhase.Ended), Reading("s4", 50, AgentPhase.Ended), Reading("o1", 50, AgentPhase.Ended, "opencode")],
                new HashSet<string>(), true),
        }).Agents.ToDictionary(a => a.Id, a => a.Activity);
        Assert.Equal(new() { ["run"] = "coding", ["broke"] = "error", ["done"] = "idle", ["s1"] = "sleeping", ["s2"] = "sleeping", ["s3"] = "sleeping", ["o1"] = "sleeping" }, agents);
    }

    [Fact]
    public void Runs_left_open_by_a_closed_T3_are_not_shown_as_working() =>
        Assert.Equal("sleeping", Build(new() { T3 = new([Reading("run", 60, AgentPhase.Active)], new HashSet<string>(), false) }).Agents.Single().Activity);

    [Fact]
    public void OpenCode_sessions_run_by_T3_are_not_shown_twice()
    {
        var state = Build(new()
        {
            T3 = new([], new HashSet<string> { "ses_t3" }, true),
            OpenCode = new([new("ses_t3", Reading("a", 0, AgentPhase.Active, "opencode")), new("ses_own", Reading("b", 0, AgentPhase.Active, "opencode"))], []),
        });
        Assert.Equal("b", Assert.Single(state.Agents).Id);
    }

    [Fact]
    public void A_disconnected_vps_keeps_its_agents_asleep()
    {
        var agent = new Agent("v", "vps", "hermes", "Hermes", "Title", null, "writing", Now, Now);
        var state = Build(new() { Vps = new(false, "Down", Now, Now, [agent], null, []) });
        Assert.Equal("sleeping", state.Agents.Single().Activity);
        Assert.Equal(new HostStatus(false, "Down", Now, "box"), state.Hosts.Vps);
    }

    [Fact]
    public void Laptop_and_vps_requests_are_summed_by_jakarta_day()
    {
        var before = new CommandCodeRequest(DateTimeOffset.Parse("2026-12-28T16:59:00Z"), 1, 10);
        var after = new CommandCodeRequest(DateTimeOffset.Parse("2026-12-28T17:01:00Z"), 2, 20);
        var state = Build(new() { OpenCode = new([], [before, after]), Vps = new(true, null, Now, Now, [], null, [after]) });
        Assert.Equal(new Today(40, 4, 2), state.Limits[2].Today);
        Assert.Equal((10, 40), (state.History[^2].Commandcode, state.History[^1].Commandcode));
    }

    static VpsReading CrewSeen(bool connected, DateTimeOffset seenAt) => new(connected, null, seenAt, seenAt, [], null, [])
    {
        Crew = [new("Igris", [new(DateTimeOffset.Parse("2026-12-28T16:45:00Z"), 1000), new(DateTimeOffset.Parse("2026-12-28T17:00:00Z"), 7)]),
            new("Atlas", null), new("Nix", [new(Now.AddMinutes(-10), 20)])],
    };

    [Fact]
    public void Crew_tokens_are_those_of_today_with_the_busiest_first()
    {
        var crew = Build(new() { Vps = CrewSeen(true, Now) }).Crew!;
        Assert.Equal([new("Nix", 20), new("Igris", 7), new("Atlas", null)], crew.Members);
        Assert.Equal(("Igris", 27L, "not readable: Atlas"), (crew.Lead, crew.Tokens, crew.Note));
    }

    [Fact]
    public void Crew_tokens_of_a_day_the_vps_did_not_show_are_unknown()
    {
        Assert.Null(Build(new()).Crew);
        var sameDay = Build(new() { Vps = CrewSeen(false, Now.AddHours(-1)) }).Crew!;
        Assert.Equal(27, sameDay.Tokens);
        Assert.Equal("VPS offline, not readable: Atlas", sameDay.Note);
        var dayBefore = Build(new() { Vps = CrewSeen(false, Now.AddHours(-3)) }).Crew!;
        Assert.Null(dayBefore.Tokens);
        Assert.All(dayBefore.Members, m => Assert.Null(m.Tokens));
    }

    [Fact]
    public void Days_follow_the_windows_time_zone()
    {
        var jakarta = FarmCalendar.Zone;
        FarmCalendar.Zone = TimeZoneInfo.Utc;
        try
        {
            var request = new CommandCodeRequest(DateTimeOffset.Parse("2026-12-28T16:59:00Z"), 1, 10);
            var state = Build(new() { Vps = new(true, null, Now, Now, [], null, [request]) });
            Assert.Equal(("2026-12-28", 10), (state.History[^1].Day, state.History[^1].Commandcode));
        }
        finally { FarmCalendar.Zone = jakarta; }
    }

    [Fact]
    public void Laptop_spend_alone_is_never_shown_as_the_total()
    {
        var openCode = new OpenCodeReading([], [new(Now.AddMinutes(-5), 1, 10), new(Now.AddDays(-2), 1, 10)]);
        foreach (var vps in new[] { VpsReading.Connecting, new(true, "Not readable on the VPS: 9router", Now, null, [], null, []) })
        {
            var state = Build(new() { OpenCode = openCode, Vps = vps });
            Assert.Equal(Today.Unknown, state.Limits[2].Today);
            Assert.All(state.History, d => Assert.Null(d.Commandcode));
            Assert.All(state.Limits[2].Windows, w => Assert.Null(w.UsedUsd));
        }
        Assert.Equal("VPS not reached yet", Build(new() { OpenCode = openCode }).Limits[2].Note);
    }

    [Fact]
    public void Days_that_began_after_the_vps_went_away_are_unknown()
    {
        var state = Build(new() { OpenCode = new([], [new(Now.AddMinutes(-5), 1, 10)]), Vps = new(false, "Down", Now.AddDays(-2), Now.AddDays(-2), [], null, []) });
        Assert.Equal(Today.Unknown, state.Limits[2].Today);
        Assert.Equal([0L, 0L, 0L, 0L, 0L, null, null], state.History.Select(d => d.Commandcode));
    }

    [Fact]
    public void A_reset_the_vps_did_not_witness_is_unknown_and_a_witnessed_one_is_zero()
    {
        var quota = new Quota(Now.AddHours(-4), [new("five_hour", 13.5, 14, Now.AddMinutes(-30))]);
        LimitWindow FiveHours(bool connected, DateTimeOffset seen, DateTimeOffset complete) =>
            Build(new() { Vps = new(connected, null, seen, complete, [], quota, []) }).Limits[2].Windows[0];
        Assert.Equal(0, FiveHours(true, Now.AddSeconds(-8), Now.AddSeconds(-8)).UsedPercent);
        Assert.Null(FiveHours(false, Now.AddHours(-1), Now.AddHours(-1)).UsedPercent);
        Assert.Null(FiveHours(true, Now, Now.AddHours(-1)).UsedPercent);
    }

    [Fact]
    public void An_OpenCode_turn_quiet_for_half_an_hour_has_died()
    {
        OpenCodeSession Session(string id, int quiet, bool onlyWhileActive = false) => new(id, Reading(id, quiet, AgentPhase.Active, "opencode"), onlyWhileActive);
        var agents = Build(new() { OpenCode = new([Session("works", 29), Session("died", 31), Session("helper", 29, true), Session("deadHelper", 31, true)], []) })
            .Agents.ToDictionary(a => a.Id, a => a.Activity);
        Assert.Equal(new() { ["works"] = "coding", ["helper"] = "coding", ["died"] = "sleeping" }, agents);
    }

    [Theory]
    [InlineData(20, "coding", "coding")]
    [InlineData(40, "idle", "sleeping")]
    public void Agents_of_a_source_that_keeps_failing_go_to_rest(int failingSeconds, string recent, string old)
    {
        foreach (var source in new[] { Sources.T3Agents, Sources.OpenCode })
        {
            AgentReading[] readings = [Reading("recent", 2, AgentPhase.Active, "opencode"), Reading("old", 15, AgentPhase.Active, "opencode")];
            var state = Build(new()
            {
                T3 = source == Sources.T3Agents ? new(readings, new HashSet<string>(), true) : null,
                OpenCode = source == Sources.OpenCode ? new([.. readings.Select(r => new OpenCodeSession(r.Agent.Id, r))], []) : null,
                Failures = new Readings().Failures.Add(source, new("Broken", Now.AddSeconds(-failingSeconds))),
            });
            Assert.Equal(new() { ["recent"] = recent, ["old"] = old }, state.Agents.ToDictionary(a => a.Id, a => a.Activity));
            Assert.Equal("Broken", state.Hosts.Laptop.Note);
        }
    }

    [Fact]
    public void A_failure_keeps_the_time_it_began()
    {
        var store = new ReadingStore();
        store.Fail("x", "Broken");
        var since = store.Current.Failures["x"].Since;
        store.Fail("x", "Broken");
        Assert.Equal(since, store.Current.Failures["x"].Since);
        store.Recover("x");
        Assert.Empty(store.Current.Failures);
    }

    [Fact]
    public void Titles_can_be_hidden() =>
        Assert.Null(Build(new() { T3 = new([Reading("a", 0, AgentPhase.Active)], new HashSet<string>(), true) }, Visible with { HideTitles = true }).Agents.Single().Title);

    [Fact]
    public void The_json_follows_the_contract()
    {
        var root = JsonDocument.Parse(StateJson.Serialize(Build(new() { Claude = Limits(1) }))).RootElement;
        Assert.Equal("2026-12-28T19:10:00.000Z", root.GetProperty("now").GetString());
        Assert.Equal(["type", "now", "limits", "history", "crew", "agents", "hosts", "settings"], root.EnumerateObject().Select(p => p.Name));
        Assert.Equal(["id", "name", "status", "note", "checkedAt", "estimated", "windows", "today"], root.GetProperty("limits")[0].EnumerateObject().Select(p => p.Name));
        Assert.Equal(["id", "label", "usedPercent", "resetsAt", "durationMins", "usedUsd", "limitUsd"], root.GetProperty("limits")[0].GetProperty("windows")[0].EnumerateObject().Select(p => p.Name));
        Assert.Equal(["day", "claude", "gemini", "commandcode"], root.GetProperty("history")[0].EnumerateObject().Select(p => p.Name));
        Assert.Equal(["vpsTarget", "hideTitles", "panelPinned", "notifyAt", "startWithWindows", "phoneUrl"], root.GetProperty("settings").EnumerateObject().Select(p => p.Name));
    }

    [Fact]
    public void Alerts_fire_once_per_level_until_the_window_resets()
    {
        IReadOnlyDictionary<string, AlertRecord> sent = new Dictionary<string, AlertRecord>();
        int Alerts(double used, DateTimeOffset at, string status = "ok")
        {
            var limit = new ProviderLimits("claude", "Claude", status, null, Now, false, [new("five_hour", "5 hours", used, at.AddHours(1), 300)], Today.Unknown);
            (var messages, sent) = LimitAlerts.Plan([limit], 80, sent, at);
            return messages.Count;
        }
        Assert.Equal(0, Alerts(79, Now));
        Assert.Equal(0, Alerts(90, Now, "unavailable"));
        Assert.Equal(1, Alerts(81, Now));
        Assert.Equal(0, Alerts(85, Now.AddMinutes(10)));
        Assert.Equal(1, Alerts(95, Now.AddMinutes(20)));
        Assert.Equal(0, Alerts(99, Now.AddMinutes(30)));
        Assert.Equal(1, Alerts(82, Now.AddMinutes(90)));
    }

    static int Alerts(double used, int notifyAt, DateTimeOffset resetsAt, IReadOnlyDictionary<string, AlertRecord> sent, DateTimeOffset at) =>
        LimitAlerts.Plan([new("claude", "Claude", "ok", null, Now, false, [new("seven_day", "Weekly", used, resetsAt, 10080)], Today.Unknown)], notifyAt, sent, at).Messages.Count;

    [Fact]
    public void A_window_that_reset_early_alerts_again()
    {
        var sent = new Dictionary<string, AlertRecord> { ["claude/seven_day"] = new(80, Now.AddDays(5)) };
        Assert.Equal(1, Alerts(90, 80, Now.AddDays(9), sent, Now.AddDays(4)));
        Assert.Equal(0, Alerts(90, 80, Now.AddDays(5).AddMinutes(20), sent, Now.AddDays(4)));
    }

    [Fact]
    public void No_alert_comes_before_the_chosen_level()
    {
        var none = new Dictionary<string, AlertRecord>();
        Assert.Equal((0, 0, 1), (Alerts(99.5, 100, Now.AddDays(1), none, Now), Alerts(95.5, 99, Now.AddDays(1), none, Now), Alerts(100, 100, Now.AddDays(1), none, Now)));
    }

    [Fact]
    public void Start_with_windows_is_on_only_for_this_exe()
    {
        Assert.True(StartWithWindows.StartsThisApp($"\"{Environment.ProcessPath!.ToUpperInvariant()}\""));
        Assert.False(StartWithWindows.StartsThisApp("\"C:\\old\\Tokendew.exe\""));
        Assert.False(StartWithWindows.StartsThisApp(null));
    }

    [Fact]
    public void The_tray_shows_the_worst_known_window()
    {
        SproutMood Mood(double? used, string status = "ok") =>
            TrayStatus.MoodOf([new("claude", "Claude", status, null, null, false, [new("a", "A", 5, null, null), new("b", "B", used, null, null)], Today.Unknown)], 80);
        Assert.Equal([SproutMood.Fresh, SproutMood.Thirsty, SproutMood.Wilting, SproutMood.Fresh, SproutMood.Unknown], [Mood(79), Mood(80), Mood(95), Mood(null), Mood(99, "unavailable")]);
    }

    [Fact]
    public void The_farm_window_returns_to_a_visible_monitor()
    {
        Rectangle main = new(0, 0, 1920, 1040), second = new(1920, 0, 1280, 1000);
        Assert.Equal(new(2000, 100, 800, 600), FarmWindow.Place(new(2000, 100, 800, 600, false), [main, second], main, 1));
        Assert.Equal(new(448, 170, 1024, 700), FarmWindow.Place(new(2000, 100, 800, 600, false), [main], main, 1));
        Assert.Equal(new(1120, 440, 800, 600), FarmWindow.Place(new(1800, 900, 800, 600, false), [main], main, 1));
    }
}
