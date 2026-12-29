using Tokendew.State;

namespace Tokendew.Tests;

public class CommandCodeWindowsTests
{
    static readonly DateTimeOffset Generated = At("2026-12-28T17:00:00Z");

    static DateTimeOffset At(string text) => DateTimeOffset.Parse(text);

    static CommandCodeRequest Spend(string at, double cost) => new(At(at), cost, 1000);

    static Quota Snapshot(string? fiveHour = "2026-12-28T20:00:00Z", string? week = "2026-12-30T00:00:00Z", string? month = "2027-01-22T04:00:00Z", double used = 1) => new(Generated,
    [
        new("five_hour", used, 14, fiveHour is null ? null : At(fiveHour)),
        new("seven_day", 7, 35, week is null ? null : At(week)),
        new("month", 14, 70, month is null ? null : At(month)),
    ]);

    static CommandCodeEstimate Compute(Quota? quota, IEnumerable<CommandCodeRequest> requests, DateTimeOffset now) => CommandCodeWindows.Compute(quota, requests, now, now);

    static LimitWindow Window(CommandCodeEstimate estimate, string id) => estimate.Windows.Single(w => w.Id == id);

    [Fact]
    public void Before_reset_only_requests_after_the_snapshot_are_added()
    {
        var result = Compute(Snapshot(),
            [Spend("2026-12-28T16:59:59Z", 5), Spend("2026-12-28T17:00:00Z", 5), Spend("2026-12-28T17:00:01Z", 0.4)], At("2026-12-28T18:00:00Z"));

        var window = Window(result, "five_hour");
        Assert.Equal(1.4, window.UsedUsd!.Value, 6);
        Assert.Equal(10, window.UsedPercent);
        Assert.Equal(At("2026-12-28T20:00:00Z"), window.ResetsAt);
        Assert.Equal(14, window.LimitUsd);
        Assert.True(result.Estimated);
        Assert.Equal(LimitStatus.Ok, result.Status);
        Assert.Equal(Generated, result.CheckedAt);
    }

    [Fact]
    public void Nothing_added_is_not_an_estimate()
    {
        var result = Compute(Snapshot(), [Spend("2026-12-28T10:00:00Z", 5)], At("2026-12-28T18:00:00Z"));
        Assert.False(result.Estimated);
        Assert.Equal(1, Window(result, "five_hour").UsedUsd);
        Assert.Equal("Official at 00:00", result.Note);
    }

    [Fact]
    public void After_reset_the_window_opens_on_the_first_request()
    {
        var result = Compute(Snapshot(),
            [Spend("2026-12-28T19:59:00Z", 3), Spend("2026-12-28T20:30:00Z", 0.7), Spend("2026-12-28T21:00:00Z", 0.7)], At("2026-12-28T22:00:00Z"));

        var window = Window(result, "five_hour");
        Assert.Equal(1.4, window.UsedUsd!.Value, 6);
        Assert.Equal(At("2026-12-29T01:30:00Z"), window.ResetsAt);
        Assert.Equal(7 + 4.4, Window(result, "seven_day").UsedUsd!.Value, 6);
    }

    [Fact]
    public void After_reset_without_requests_nothing_is_used()
    {
        var result = Compute(Snapshot(), [Spend("2026-12-28T19:00:00Z", 3)], At("2026-12-28T22:00:00Z"));
        var window = Window(result, "five_hour");
        Assert.Equal(0, window.UsedUsd);
        Assert.Equal(0, window.UsedPercent);
        Assert.Null(window.ResetsAt);
    }

    [Fact]
    public void Several_elapsed_windows_are_chained()
    {
        var result = Compute(Snapshot(),
            [Spend("2026-12-28T20:30:00Z", 1), Spend("2026-12-29T01:29:00Z", 1), Spend("2026-12-29T03:00:00Z", 2), Spend("2026-12-29T03:10:00Z", 0.8)], At("2026-12-29T04:00:00Z"));
        var window = Window(result, "five_hour");
        Assert.Equal(2.8, window.UsedUsd!.Value, 6);
        Assert.Equal(At("2026-12-29T08:00:00Z"), window.ResetsAt);
    }

    [Fact]
    public void A_chained_window_that_ended_too_leaves_nothing_used()
    {
        var result = Compute(Snapshot(), [Spend("2026-12-28T20:30:00Z", 1)], At("2026-12-29T01:30:00Z"));
        var window = Window(result, "five_hour");
        Assert.Equal(0, window.UsedUsd);
        Assert.Null(window.ResetsAt);
    }

    [Fact]
    public void A_window_not_open_at_the_snapshot_opens_with_the_next_request()
    {
        var result = Compute(Snapshot(fiveHour: null, used: 0), [Spend("2026-12-28T16:00:00Z", 9), Spend("2026-12-28T17:10:00Z", 0.7)], At("2026-12-28T18:00:00Z"));
        var window = Window(result, "five_hour");
        Assert.Equal(0.7, window.UsedUsd);
        Assert.Equal(At("2026-12-28T22:10:00Z"), window.ResetsAt);
    }

    [Theory]
    [InlineData("2027-01-31T04:00:00Z", "2027-02-10T00:00:00Z", "2027-02-28T04:00:00Z")]
    [InlineData("2027-01-31T04:00:00Z", "2027-03-01T00:00:00Z", "2027-03-31T04:00:00Z")]
    public void The_month_restarts_at_its_reset_and_keeps_its_day(string reset, string now, string expectedReset)
    {
        var result = Compute(Snapshot(month: reset), [Spend("2027-01-31T03:59:00Z", 50), Spend("2027-01-31T05:00:00Z", 7), Spend("2027-02-28T05:00:00Z", 14)], At(now));
        var window = Window(result, "month");
        Assert.Equal(At(expectedReset), window.ResetsAt);
        Assert.Equal(At(now) > At("2027-02-28T04:00:00Z") ? 14 : 7, window.UsedUsd);
    }

    [Fact]
    public void A_calendar_month_reports_its_real_length() =>
        Assert.Equal(44640, Window(Compute(Snapshot(), [], At("2026-12-28T18:00:00Z")), "month").DurationMins);

    [Fact]
    public void An_old_snapshot_is_stale()
    {
        var result = Compute(Snapshot(), [], Generated.AddHours(9.5));
        Assert.Equal(LimitStatus.Stale, result.Status);
        Assert.Contains("9 h ago", result.Note);
    }

    [Fact]
    public void Without_a_snapshot_no_percentage_or_limit_is_invented()
    {
        var result = Compute(null, [Spend("2026-12-28T17:30:00Z", 0.5), Spend("2026-12-27T17:30:00Z", 2)], At("2026-12-28T18:00:00Z"));
        Assert.Equal(LimitStatus.Unavailable, result.Status);
        Assert.NotNull(result.Note);
        Assert.All(result.Windows, w => { Assert.Null(w.UsedPercent); Assert.Null(w.LimitUsd); Assert.Null(w.ResetsAt); });
        Assert.Equal(0.5, Window(result, "five_hour").UsedUsd);
        Assert.Equal(2.5, Window(result, "seven_day").UsedUsd);
    }

    [Fact]
    public void A_missing_window_or_total_stays_unknown()
    {
        var result = Compute(new(Generated, [new("five_hour", 1, null, At("2026-12-28T20:00:00Z"))]), [], At("2026-12-28T18:00:00Z"));
        Assert.Null(Window(result, "five_hour").UsedPercent);
        Assert.Null(Window(result, "seven_day").UsedUsd);
    }

    [Fact]
    public void Requests_from_the_future_are_ignored() =>
        Assert.False(Compute(Snapshot(), [Spend("2026-12-28T19:00:00Z", 5)], At("2026-12-28T18:00:00Z")).Estimated);

    [Theory]
    [InlineData("five_hour", "2026-12-28T22:00:00Z", "2026-12-28T19:00:00Z")]
    [InlineData("seven_day", "2026-12-30T01:00:00Z", "2026-12-29T23:00:00Z")]
    [InlineData("month", "2027-01-23T00:00:00Z", "2027-01-22T03:00:00Z")]
    public void A_window_that_reset_after_the_spend_was_last_complete_is_unknown(string id, string now, string completeUntil)
    {
        CommandCodeRequest[] laptopOnly = [new(At(now).AddMinutes(-5), 0.5, 1000)];
        foreach (var requests in new[] { [], laptopOnly })
        {
            var result = CommandCodeWindows.Compute(Snapshot(), requests, At(now), At(completeUntil));
            var window = Window(result, id);
            Assert.Equal((null, null, null), (window.UsedPercent, window.UsedUsd, window.ResetsAt));
            Assert.NotNull(window.LimitUsd);
            Assert.Contains("unknown", result.Note);
        }
    }

    [Fact]
    public void A_window_opened_after_the_reset_and_closed_out_of_sight_is_unknown_too()
    {
        CommandCodeRequest[] requests = [Spend("2026-12-28T20:30:00Z", 1)];
        LimitWindow FiveHours(string now) => Window(CommandCodeWindows.Compute(Snapshot(), requests, At(now), At("2026-12-28T21:00:00Z")), "five_hour");
        Assert.Equal(1, FiveHours("2026-12-29T01:00:00Z").UsedUsd);
        Assert.Null(FiveHours("2026-12-29T02:00:00Z").UsedUsd);
    }

    [Fact]
    public void Without_a_snapshot_spend_the_vps_never_confirmed_is_unknown() =>
        Assert.All(CommandCodeWindows.Compute(null, [Spend("2026-12-28T17:30:00Z", 0.5)], At("2026-12-28T18:00:00Z"), null).Windows, w => Assert.Null(w.UsedUsd));
}
