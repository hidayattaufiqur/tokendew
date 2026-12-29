using Microsoft.Data.Sqlite;
using Tokendew.Collectors;
using Tokendew.State;

namespace Tokendew.Tests;

public sealed class FileAndDatabaseTests : IDisposable
{
    readonly string folder = Directory.CreateTempSubdirectory("tokendew-tests-").FullName;
    readonly SqliteConnection writer;
    readonly ReadOnlyDatabase database;
    readonly string path;

    public FileAndDatabaseTests()
    {
        path = Path.Combine(folder, "state.sqlite");
        writer = new SqliteConnection($"Data Source={path};Pooling=False");
        writer.Open();
        Run("""
            PRAGMA journal_mode = WAL;
            CREATE TABLE orchestration_v2_projection_runs (run_id TEXT PRIMARY KEY, thread_id TEXT, ordinal INTEGER, provider TEXT, status TEXT, requested_at TEXT, completed_at TEXT, payload_json TEXT);
            CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT PRIMARY KEY, title TEXT, updated_at TEXT, archived_at TEXT, deleted_at TEXT, payload_json TEXT);
            CREATE TABLE orchestration_v2_projection_turn_items (turn_item_id INTEGER PRIMARY KEY, thread_id TEXT, ordinal INTEGER, type TEXT, status TEXT, updated_at TEXT, payload_json TEXT);
            CREATE TABLE orchestration_v2_projection_subagents (subagent_id TEXT PRIMARY KEY, thread_id TEXT, provider TEXT, child_thread_id TEXT, status TEXT, started_at TEXT, updated_at TEXT, payload_json TEXT);
            CREATE TABLE orchestration_v2_projection_runtime_requests (runtime_request_id INTEGER PRIMARY KEY, thread_id TEXT, status TEXT);
            CREATE TABLE orchestration_v2_projection_provider_threads (provider_thread_id INTEGER PRIMARY KEY, driver TEXT, payload_json TEXT);
            """);
        database = new(path);
    }

    void Run(string sql)
    {
        using var command = writer.CreateCommand();
        command.CommandText = sql;
        command.ExecuteNonQuery();
    }

    void Thread(string id, string status, string provider = "claudeAgent", string relationship = "null", string? completedAt = null)
    {
        var completed = completedAt is null ? "NULL" : $"'{completedAt}'";
        Run($$$"""
            INSERT INTO orchestration_v2_projection_threads VALUES ('{{{id}}}', 'Title {{{id}}}', '2026-12-28T10:00:00Z', NULL, NULL, '{"lineage":{"relationshipToParent":{{{relationship}}}}}');
            INSERT INTO orchestration_v2_projection_runs VALUES ('run-{{{id}}}', '{{{id}}}', 1, '{{{provider}}}', '{{{status}}}', '2026-12-28T10:00:00Z', {{{completed}}}, '{"startedAt":"2026-12-28T10:00:05Z","modelSelection":{"model":"p/model"}}');
            """);
    }

    void Item(string thread, int ordinal, string type, string status, string at, string payload = "{}") =>
        Run($"INSERT INTO orchestration_v2_projection_turn_items (thread_id, ordinal, type, status, updated_at, payload_json) VALUES ('{thread}', {ordinal}, '{type}', '{status}', '2026-12-28T{at}Z', '{payload}')");

    void Subagent(string id, string parent, string child, string model) =>
        Run($$"""INSERT INTO orchestration_v2_projection_subagents VALUES ('{{id}}', '{{parent}}', 'claudeAgent', '{{child}}', 'running', '2026-12-28T10:01:00Z', '2026-12-28T10:01:00Z', '{"title":"Job {{id}}","model":{{model}}}')""");

    Dictionary<string, AgentReading> Read() => database.Read(session => new T3AgentReader(session).Read()).Agents.ToDictionary(a => a.Agent.Id[3..]);

    [Fact]
    public void Active_runs_show_what_they_are_doing()
    {
        Thread("tool", "running", "antigravity");
        Item("tool", 1, "command_execution", "completed", "10:00:10");
        Item("tool", 2, "dynamic_tool", "running", "10:00:12", """{"toolName":"Grep","output":"private"}""");
        Item("tool", 3, "reasoning", "completed", "10:00:13");
        Thread("background", "running");
        Item("background", 1, "command_execution", "running", "10:00:10");
        Item("background", 2, "file_change", "completed", "10:09:00");
        Item("background", 3, "checkpoint", "completed", "10:09:01");
        Thread("asks", "running", "opencode");
        Item("asks", 1, "reasoning", "completed", "10:00:10");
        Run("INSERT INTO orchestration_v2_projection_runtime_requests (thread_id, status) VALUES ('asks', 'pending')");
        Thread("fresh", "running");

        var agents = Read();
        Assert.Equal(("searching", "Gemini", "model"), (agents["tool"].Agent.Activity, agents["tool"].Agent.Name, agents["tool"].Agent.Model));
        Assert.Equal("coding", agents["background"].Agent.Activity);
        Assert.Equal("waiting", agents["asks"].Agent.Activity);
        Assert.Equal("thinking", agents["fresh"].Agent.Activity);
        Assert.All(agents.Values, a => Assert.Equal(AgentPhase.Active, a.Phase));
    }

    [Fact]
    public void Helpers_are_agents_but_the_workflow_around_them_is_not()
    {
        Thread("main", "completed", completedAt: "2026-12-28T10:02:00Z");
        Subagent("workflow", "main", "flow", "null");
        Item("flow", 1, "user_message", "completed", "10:01:00");
        Subagent("worker", "flow", "work", "\"claude-opus\"");
        Item("work", 1, "file_change", "running", "10:01:10");

        var agents = Read();
        Assert.Equal(["main", "work"], agents.Keys.Order());
        Assert.Equal("delegating", agents["main"].Agent.Activity);
        Assert.Equal(("Claude helper", "Job worker", "coding"), (agents["work"].Agent.Name, agents["work"].Agent.Title, agents["work"].Agent.Activity));
    }

    [Fact]
    public void Ended_threads_keep_how_they_ended_and_helper_threads_disappear()
    {
        Thread("good", "completed", completedAt: "2026-12-28T10:02:00Z");
        Thread("bad", "failed", completedAt: "2026-12-28T10:03:00Z");
        Thread("helper", "completed", relationship: "\"subagent\"", completedAt: "2026-12-28T10:03:00Z");
        var agents = Read();
        Assert.Equal(["bad", "good"], agents.Keys.Order());
        Assert.Equal((AgentPhase.Failed, AgentPhase.Ended), (agents["bad"].Phase, agents["good"].Phase));
    }

    [Fact]
    public void Changes_are_noticed_and_writes_are_impossible()
    {
        Assert.True(database.ChangedSinceLastRead());
        Read();
        Assert.False(database.ChangedSinceLastRead());
        Thread("new", "running");
        Assert.True(database.ChangedSinceLastRead());
        Assert.Throws<SqliteException>(() => database.Read(s => s.Query("DELETE FROM orchestration_v2_projection_runs RETURNING 1", row => row.GetInt32(0))));
        Assert.True(database.ChangedSinceLastRead());
    }

    [Fact]
    public void A_change_that_reuses_the_log_file_is_noticed()
    {
        for (var i = 0; i < 20; i++) Thread($"old{i}", "running");
        Run("PRAGMA wal_checkpoint(RESTART)");
        var size = new FileInfo(path + "-wal").Length;
        for (var i = 0; i < 5; i++)
        {
            Read();
            Assert.False(database.ChangedSinceLastRead());
            Thread($"new{i}", "running");
            Assert.True(database.ChangedSinceLastRead());
        }
        Assert.Equal(size, new FileInfo(path + "-wal").Length);
        Assert.Equal(25, Read().Count);
    }

    [Fact]
    public void Between_two_reads_another_program_can_lock_shrink_and_restore_the_database()
    {
        Thread("a", "running");
        Assert.Single(Read());
        Run("PRAGMA busy_timeout = 0; PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT; VACUUM; PRAGMA journal_mode = DELETE");
        Run("PRAGMA locking_mode = NORMAL; PRAGMA journal_mode = WAL");
        Assert.Single(Read());
        writer.Close();
        Read();
        File.Delete(path + "-wal");
        File.Delete(path + "-shm");
    }

    [Fact]
    public void Settings_survive_a_round_trip_and_a_broken_file_is_kept_aside()
    {
        var settings = Path.Combine(folder, "settings.json");
        Assert.Equal(new Settings(), SettingsFile.Load(settings));
        var saved = new Settings { NotifyAt = 70, VpsTarget = "me@box", FarmBounds = new(1, 2, 3, 4, true) };
        SettingsFile.Save(settings, saved);
        Assert.Equal(saved, SettingsFile.Load(settings));
        foreach (var broken in new[] { "{ half", """{"vpsTarget":"-oX@y"}""", """{"vpsTarget":null}""", """{"notifyAt":900}""" })
        {
            File.WriteAllText(settings, broken);
            Assert.Equal(new Settings(), SettingsFile.Load(settings));
            Assert.False(File.Exists(settings));
            Assert.Equal(broken, File.ReadAllText(Path.Combine(folder, "settings.broken.json")));
        }
    }

    public void Dispose()
    {
        writer.Dispose();
        Directory.Delete(folder, recursive: true);
    }
}
