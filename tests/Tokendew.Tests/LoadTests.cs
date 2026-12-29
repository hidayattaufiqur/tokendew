using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Tokendew.State;

namespace Tokendew.Tests;

public class LoadTests
{
    static readonly DateTimeOffset Now = DateTimeOffset.Parse("2026-12-28T19:10:07Z");

    internal static Load Load(double? cpu) => new(cpu, 4, new(3, 8), new(1, 2), new(91, 159), 188168);

    static Readings Measured(params IEnumerable<(double SecondsAgo, double? Cpu)> samples) =>
        samples.Aggregate(new Readings(), (r, s) => r.WithLoad(Hosts.Vps, Load(s.Cpu), Now.AddSeconds(-s.SecondsAgo)));

    static HostStatuses Shown(Readings readings, double secondsLater = 0) =>
        StateBuilder.Build(readings, new("", false, false, 80, false), Now.AddSeconds(secondsLater)).Hosts;

    [Fact]
    public void A_load_belongs_to_its_host_and_disappears_after_fifteen_seconds()
    {
        var readings = Measured((0, 23.4));
        Assert.Null(Shown(readings).Laptop.Load);
        var load = Shown(readings, 15).Vps.Load!;
        Assert.Equal((Now, 23.4, 4, new(3, 8), new(1, 2), new(91, 159), 188168L), (load.At, load.Cpu, load.Cores, load.Memory, load.Swap, load.Disk, load.UptimeSeconds));
        Assert.Null(Shown(readings, 15.1).Vps.Load);
        Assert.Null(Shown(new()).Vps.Load);
    }

    [Fact]
    public void The_history_has_an_average_per_ten_seconds_and_null_where_nothing_was_measured()
    {
        var history = Shown(Measured((598, 99), (597, 7), (31, 80), (26, 10), (21, 21), (9, null), (8, null), (6, 30), (0, 31.11))).Vps.Load!.CpuHistory;
        Assert.Equal(60, history.Count);
        Assert.Equal((7, 80, 15.5, null, 30.6), (history[0], history[^4], history[^3], history[^2], history[^1]));
        Assert.Equal(56, history.Count(cpu => cpu is null));
    }

    [Fact]
    public void The_history_stays_the_same_until_a_new_sample_comes()
    {
        var readings = Measured((14, 10), (9, 20), (0, 30));
        Assert.Equal(Shown(readings).Vps.Load!.CpuHistory, Shown(readings, 9).Vps.Load!.CpuHistory);
        var next = Shown(readings.WithLoad(Hosts.Vps, Load(40), Now.AddSeconds(2)), 2).Vps.Load!.CpuHistory;
        Assert.Equal(Shown(readings).Vps.Load!.CpuHistory.SkipLast(1), next.SkipLast(1));
    }

    [Fact]
    public void Samples_are_kept_for_ten_minutes()
    {
        var kept = Measured(Enumerable.Range(0, 1000).Select(i => (2000.0 - i * 2, (double?)i))).Loads[Hosts.Vps];
        Assert.Equal((300, Now.AddSeconds(-600)), (kept.Count, kept[0].At));
    }

    [Theory]
    [InlineData("cpu", "-0.1")]
    [InlineData("cpu", "100.1")]
    [InlineData("cpu", "1e999")]
    [InlineData("cpu", "\"NaN\"")]
    [InlineData("cores", "0")]
    [InlineData("cores", "null")]
    [InlineData("memory", "null")]
    [InlineData("memory", """{"used":9,"total":8}""")]
    [InlineData("memory", """{"used":-1,"total":8}""")]
    [InlineData("memory", """{"used":1e300,"total":1e300}""")]
    [InlineData("swap", """{"used":0,"total":0}""")]
    [InlineData("disk", """{"used":1}""")]
    [InlineData("disk", """{"used":9,"total":8}""")]
    [InlineData("uptimeSeconds", "-1")]
    public void A_number_out_of_range_rejects_the_load(string name, string value)
    {
        var root = JsonNode.Parse(Load(null).ToJson())!;
        Assert.Equal(Load(null), State.Load.Parse(Encoding.UTF8.GetBytes(root.ToJsonString())));
        var json = root.ToJsonString().Replace($"\"{name}\":{root[name]?.ToJsonString() ?? "null"}", $"\"{name}\":{value}");
        Assert.Contains($"\"{name}\":{value}", json);
        Assert.ThrowsAny<JsonException>(() => State.Load.Parse(Encoding.UTF8.GetBytes(json)));
    }

    [Fact]
    public void The_json_of_a_load_follows_the_contract()
    {
        var load = JsonDocument.Parse(StateJson.Serialize(StateBuilder.Build(Measured((0, 1)), new("", false, false, 80, false), Now))).RootElement
            .GetProperty("hosts").GetProperty("vps").GetProperty("load");
        Assert.Equal(["at", "cpu", "cores", "memory", "swap", "disk", "uptimeSeconds", "cpuHistory"], load.EnumerateObject().Select(p => p.Name));
        Assert.Equal("""{"used":3,"total":8}""", load.GetProperty("memory").GetRawText());
        Assert.Equal(JsonValueKind.Null, load.GetProperty("cpuHistory")[0].ValueKind);
    }
}
