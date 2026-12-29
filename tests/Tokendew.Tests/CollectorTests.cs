using Microsoft.Data.Sqlite;
using Tokendew.App;
using Tokendew.Collectors;
using Tokendew.State;

namespace Tokendew.Tests;

public sealed class CollectorTests : IDisposable
{
    readonly string folder = Directory.CreateTempSubdirectory("tokendew-tests-").FullName;
    readonly ReadingStore store = new();
    readonly CancellationTokenSource stop = new();

    string InFolder(string name) => Path.Combine(folder, name);

    string[] LinesOf(string name) => System.Text.Encoding.UTF8.GetString(SharedFile.ReadAll(InFolder(name))).TrimEnd().ReplaceLineEndings("\n").Split('\n');

    static async Task Until(Func<bool> condition)
    {
        for (var deadline = DateTime.UtcNow.AddSeconds(15); !condition(); await Task.Delay(20))
            Assert.True(DateTime.UtcNow < deadline, "Nothing happened within 15 s");
    }

    [Fact]
    public async Task Copies_in_a_forked_OpenCode_session_are_not_counted_and_dead_turns_stay_visible_as_such()
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        using (var writer = new SqliteConnection($"Data Source={InFolder("opencode.db")};Pooling=False"))
        {
            writer.Open();
            using var command = writer.CreateCommand();
            command.CommandText = $$$"""
                CREATE TABLE session_v2 (id TEXT, parent_id TEXT, title TEXT, model TEXT, time_updated INTEGER, time_busy INTEGER, time_idle INTEGER, idle_outcome TEXT, time_archived INTEGER);
                CREATE TABLE session_message (id TEXT, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, data TEXT);
                CREATE TABLE session_part (message_id TEXT, type TEXT, ordinal INTEGER, time_updated INTEGER, data TEXT);
                INSERT INTO session_v2 VALUES ('dead', NULL, 'Plan', '{"id":"m"}', {{{now - 3_600_000}}}, {{{now - 3_700_000}}}, NULL, NULL, NULL);
                INSERT INTO session_message VALUES
                    ('a', 'parent', 'assistant', 1, {{{now - 9000}}}, '{"model":{"providerID":"commandcode"},"cost":0.5,"tokens":{"input":3}}'),
                    ('copy-of-a', 'fork', 'assistant', 1, {{{now - 9000}}}, '{"model":{"providerID":"commandcode"},"cost":0.5,"tokens":{"input":3}}'),
                    ('b', 'fork', 'assistant', 2, {{{now - 8000}}}, '{"model":{"providerID":"commandcode"},"cost":0.5,"tokens":{"input":3}}');
                """;
            command.ExecuteNonQuery();
        }
        var running = new OpenCodeCollector(store, InFolder("opencode.db")).Run(stop.Token);
        await Until(() => store.Current.OpenCode is not null);
        stop.Cancel();
        await running;

        Assert.Equal(2, store.Current.OpenCode!.Requests.Count);
        var state = StateBuilder.Build(store.Current, new Settings().Visible(false), DateTimeOffset.UtcNow);
        Assert.Equal(Activity.Sleeping, Assert.Single(state.Agents).Activity);
    }

    VpsCollector Vps(KillOnCloseJob job, string output)
    {
        File.WriteAllText(InFolder("output.txt"), output);
        File.WriteAllText(InFolder("ssh.cmd"), """
            @echo %*>>"%~dp0runs.txt"
            @findstr "^" >"%~dp0script.txt"
            @type "%~dp0output.txt"
            """);
        return new(store, new SshLauncher(() => "me@box", job, InFolder("ssh.cmd")), AppPaths.VpsCollector);
    }

    [Theory]
    [InlineData("[1798484500,0.25,12.5]")]
    [InlineData("[1798484500,0.25]")]
    [InlineData("[1e300,0.25,12]")]
    public async Task An_odd_line_from_the_vps_is_reported_and_the_next_try_still_comes(string request)
    {
        using var job = new KillOnCloseJob();
        var collector = Vps(job, $$$"""{"type":"snapshot","at":1,"failing":[],"load":null,"agents":[],"crew":[],"commandcode":{"quota":null,"requests":[{{{request}}}]}}""");
        var running = collector.Run(stop.Token);
        await Until(() => store.Current.Vps.Note == "The VPS collector sent something unexpected");
        Assert.False(store.Current.Vps.Connected);
        collector.Wake();
        await Until(() => LinesOf("runs.txt").Length >= 2);
        stop.Cancel();
        await running;
    }

    [Fact]
    public async Task The_script_goes_to_a_plain_remote_python_over_standard_input()
    {
        using var job = new KillOnCloseJob();
        var running = Vps(job, """{"type":"snapshot","at":1,"failing":[],"load":null,"agents":[],"crew":[],"commandcode":{"quota":null,"requests":[]}}""").Run(stop.Token);
        await Until(() => store.Current.Vps.SeenAt is not null);
        stop.Cancel();
        await running;
        Assert.Equal("-T -o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=15 -o ServerAliveCountMax=3 me@box python3 -u -", LinesOf("runs.txt")[0]);
        Assert.Equal(File.ReadAllLines(AppPaths.VpsCollector), LinesOf("script.txt"));
    }

    static readonly CommandCodeRequest Routed = new(DateTimeOffset.UtcNow.AddDays(-1), 1, 10), Direct = new(DateTimeOffset.UtcNow.AddDays(-1), 2, 20);

    static VpsLine.Snapshot Snapshot(string[] failing, params CommandCodeRequest[] requests) => new(failing, [], [], null, requests);

    [Fact]
    public void A_failing_vps_source_is_shown_for_exactly_as_long_as_it_fails()
    {
        using var job = new KillOnCloseJob();
        var collector = Vps(job, "");
        collector.Apply(Snapshot([]));
        Assert.True(store.Current.Vps.SpendIsComplete);
        for (var i = 0; i < 3; i++) collector.Apply(new VpsLine.Heartbeat(["9router"]));
        Assert.Equal("Not readable on the VPS: 9router", store.Current.Vps.Note);
        Assert.False(store.Current.Vps.SpendIsComplete);
        collector.Apply(new VpsLine.Heartbeat(["quota"]));
        Assert.True(store.Current.Vps.SpendIsComplete);
        collector.Apply(new VpsLine.Heartbeat([]));
        Assert.Null(store.Current.Vps.Note);
    }

    [Fact]
    public void An_unreadable_vps_load_is_named_and_leaves_the_spend_complete()
    {
        using var job = new KillOnCloseJob();
        var collector = Vps(job, "");
        var before = DateTimeOffset.UtcNow;
        collector.Apply(Snapshot([]) with { Load = LoadTests.Load(10) });
        collector.Apply(new VpsLine.Heartbeat([]) { Load = LoadTests.Load(20) });
        collector.Apply(new VpsLine.Heartbeat(["load"]));
        Assert.Equal("Not readable on the VPS: load", store.Current.Vps.Note);
        Assert.True(store.Current.Vps.SpendIsComplete);
        Assert.Equal([10.0, 20.0], store.Current.Loads[Hosts.Vps].Select(s => s.Load.Cpu));
        Assert.InRange(store.Current.Loads[Hosts.Vps][0].At, before, DateTimeOffset.UtcNow);
    }

    [Fact]
    public async Task The_laptop_load_comes_from_windows()
    {
        var running = new LaptopLoadCollector(store).Run(stop.Token);
        await Until(() => store.Current.Loads.GetValueOrDefault(Hosts.Laptop)?.Count == 2);
        stop.Cancel();
        await running;
        var loads = store.Current.Loads[Hosts.Laptop].Select(s => s.Load.Checked()).ToList();
        Assert.Null(loads[0].Cpu);
        Assert.NotNull(loads[1].Cpu);
        Assert.Equal(Environment.ProcessorCount, loads[1].Cores);
        Assert.Equal(new DriveInfo(Environment.SystemDirectory).TotalSize, loads[1].Disk.Total);
        GC.Collect();
        var memory = GC.GetGCMemoryInfo();
        Assert.InRange(loads[1].Memory.Total, memory.TotalAvailableMemoryBytes, long.MaxValue);
        Assert.InRange(loads[1].Memory.Used, memory.MemoryLoadBytes - loads[1].Memory.Total / 10, memory.MemoryLoadBytes + loads[1].Memory.Total / 10);
        Assert.InRange(loads[1].UptimeSeconds, Environment.TickCount64 / 1000 - 60, Environment.TickCount64 / 1000);
    }

    [Fact]
    public async Task Asking_for_a_refresh_right_after_a_sample_measures_nothing()
    {
        var times = new Queue<CpuTimes>([new(0, 0, 0, 0), new(15, 0, 1, 0), new(2000, 500, 1000, 0)]);
        var collector = new LaptopLoadCollector(store, times.Dequeue);
        var running = collector.Run(stop.Token);
        await Until(() => times.Count == 2);
        collector.Wake();
        await Until(() => times.Count == 0);
        await Until(() => store.Current.Loads[Hosts.Laptop].Count > 1);
        stop.Cancel();
        await running;
        Assert.Equal([null, 50.0], store.Current.Loads[Hosts.Laptop].Select(s => s.Load.Cpu));
    }

    [Theory]
    [InlineData(2000, 60, 80, 20, 40.0)]
    [InlineData(2000, 0, 80, 20, 100.0)]
    [InlineData(2000, 101, 80, 20, 0.0)]
    [InlineData(2000, 0, 0, 0, null)]
    [InlineData(2000, -1, 80, 20, null)]
    [InlineData(2000, -60, -80, -20, null)]
    [InlineData(10_001, 60, 80, 20, null)]
    public void Windows_counts_idle_time_as_kernel_time(long gap, long idle, long kernel, long user, double? percent) =>
        Assert.Equal(percent, new CpuTimes(5000 + gap, 1000 + idle, 1000 + kernel, 1000 + user).PercentSince(new(5000, 1000, 1000, 1000)));

    [Fact]
    public void Reconnecting_while_a_spend_source_fails_keeps_its_history_without_counting_it_twice()
    {
        using var job = new KillOnCloseJob();
        Vps(job, "").Apply(Snapshot([], Routed, Direct));
        var reconnected = Vps(job, "");
        reconnected.Apply(Snapshot(["9router"], Direct));
        Assert.Equal([Routed, Direct], store.Current.Vps.Requests);
        reconnected.Apply(Snapshot([], Routed, Routed));
        Assert.Equal([Direct, Routed, Routed], store.Current.Vps.Requests);
    }

    [Fact]
    public void Spend_older_than_the_history_is_dropped_while_the_connection_lasts()
    {
        using var job = new KillOnCloseJob();
        Vps(job, "").Apply(Snapshot([], Routed with { At = DateTimeOffset.UtcNow.AddDays(-36) }, Direct));
        Assert.Equal([Direct], store.Current.Vps.Requests);
    }

    [Fact]
    public void Quitting_survives_a_collector_that_broke() =>
        CollectorSet.WaitFor(Task.WhenAll(Task.FromException(new FormatException("odd")), Task.CompletedTask), TimeSpan.FromSeconds(1));

    public void Dispose()
    {
        stop.Dispose();
        // The children of the killed fake ssh let go of their files a moment later.
        for (var tries = 0; ; tries++)
        {
            try { Directory.Delete(folder, recursive: true); return; }
            catch (IOException) when (tries < 50) { Thread.Sleep(50); }
        }
    }
}
