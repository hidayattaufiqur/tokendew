using System.Diagnostics;
using Microsoft.Data.Sqlite;
using Tokendew.State;
using Activity = Tokendew.State.Activity;

namespace Tokendew.Collectors;

sealed class T3AgentsCollector(ReadingStore store)
    : PollingCollector(Sources.T3Agents, store, TimeSpan.FromSeconds(1.5), "T3 Code's agent list could not be read")
{
    static readonly TimeSpan WriterSilence = TimeSpan.FromMinutes(10);
    readonly ReadOnlyDatabase database = new(Path.Combine(AppPaths.T3UserData, "statev2.sqlite"));

    protected override void Collect(bool forced)
    {
        if (!database.ChangedSinceLastRead() && !forced)
        {
            var alive = WriterIsAlive();
            Store.Update(r => r.T3 is null || r.T3.WriterAlive == alive ? r : r with { T3 = r.T3 with { WriterAlive = alive } });
            return;
        }
        var agents = database.Read(session => new T3AgentReader(session).Read());
        var next = new T3Agents(agents.Agents, agents.OpenCodeSessions, WriterIsAlive());
        Store.Update(r => Same(r.T3, next) ? r : r with { T3 = next });
    }

    static bool Same(T3Agents? old, T3Agents next) =>
        old is not null && old.WriterAlive == next.WriterAlive && old.Agents.SequenceEqual(next.Agents) && old.OpenCodeSessions.SetEquals(next.OpenCodeSessions);

    bool WriterIsAlive()
    {
        if (DateTime.UtcNow - database.LastWriteUtc < WriterSilence) return true;
        var processes = Process.GetProcesses();
        try { return processes.Any(p => p.ProcessName.StartsWith("T3 Code", StringComparison.OrdinalIgnoreCase)); }
        finally { foreach (var process in processes) process.Dispose(); }
    }
}

sealed class T3AgentReader(DatabaseSession database)
{
    const string Runs = "orchestration_v2_projection_runs", Threads = "orchestration_v2_projection_threads",
        Items = "orchestration_v2_projection_turn_items", Subagents = "orchestration_v2_projection_subagents";

    internal const string ActiveRunsSql = $"""
        SELECT r.thread_id, r.provider, r.status, coalesce(json_extract(r.payload_json, '$.startedAt'), r.requested_at),
               json_extract(r.payload_json, '$.modelSelection.model'), t.title,
               json_extract(t.payload_json, '$.lineage.relationshipToParent')
        FROM {Runs} r JOIN {Threads} t ON t.thread_id = r.thread_id
        WHERE r.status IN ('queued', 'preparing', 'starting', 'running', 'waiting') AND t.deleted_at IS NULL
        ORDER BY r.status = 'queued', r.ordinal DESC
        """;

    internal const string RunningSubagentsSql = $"""
        SELECT s.subagent_id, s.thread_id, s.provider, s.child_thread_id, s.started_at, s.updated_at,
               json_extract(s.payload_json, '$.model'), json_extract(s.payload_json, '$.title')
        FROM {Subagents} s
        WHERE s.rowid IN (SELECT rowid FROM {Subagents} WHERE status NOT IN ('completed', 'failed', 'cancelled', 'interrupted'))
        """;

    internal const string RecentThreadsSql = $"""
        SELECT t.thread_id, r.provider, r.status, r.requested_at, r.completed_at, json_extract(r.payload_json, '$.modelSelection.model'), t.title
        FROM (SELECT thread_id, title FROM {Threads}
              WHERE deleted_at IS NULL AND archived_at IS NULL
                AND CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.lineage.relationshipToParent') END IS NOT 'subagent'
              ORDER BY updated_at DESC LIMIT 40) t
        JOIN {Runs} r ON r.run_id = (SELECT run_id FROM {Runs} WHERE thread_id = t.thread_id AND status <> 'queued' ORDER BY ordinal DESC LIMIT 1)
        """;

    internal const string OpenItemsSql = $"""
        SELECT type, updated_at, CASE WHEN type = 'dynamic_tool' THEN json_extract(payload_json, '$.toolName') END
        FROM {Items} WHERE thread_id = $thread AND status IN ('pending', 'running', 'waiting') ORDER BY ordinal DESC LIMIT 20
        """;

    internal const string LatestItemSql = $"""
        SELECT type, updated_at, CASE WHEN type = 'dynamic_tool' THEN json_extract(payload_json, '$.toolName') END
        FROM {Items} WHERE thread_id = $thread
          AND type NOT IN ('checkpoint', 'notification', 'system_notice', 'todo_list', 'compaction', 'thread_created', 'handoff', 'error')
        ORDER BY ordinal DESC LIMIT 1
        """;

    internal const string PendingRequestsSql = "SELECT thread_id FROM orchestration_v2_projection_runtime_requests WHERE status = 'pending'";

    internal const string OpenCodeSessionsSql = """
        SELECT CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.nativeThreadRef.nativeId') END
        FROM orchestration_v2_projection_provider_threads
        WHERE driver = 'opencode' AND CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.nativeThreadRef.nativeId') END IS NOT NULL
        """;

    static readonly HashSet<string> OpenWorkTypes = ["command_execution", "file_change", "file_search", "web_search", "dynamic_tool", "reasoning", "assistant_message"];
    static readonly HashSet<string> QuestionTypes = ["approval_request", "user_input_request", "secret_request", "link_request"];

    static readonly TimeSpan LeftInBackgroundAfter = TimeSpan.FromMinutes(1);

    record Item(string Type, DateTimeOffset At, string? Tool);
    record Work(string Activity, DateTimeOffset? At, bool HasWorkItems);
    record Subagent(string Id, string ParentThread, string Provider, string? ChildThread, DateTimeOffset? StartedAt, DateTimeOffset? UpdatedAt, string? Model, string? Title);

    HashSet<string> threadsWaiting = [];

    public (IReadOnlyList<AgentReading> Agents, IReadOnlySet<string> OpenCodeSessions) Read()
    {
        threadsWaiting = [.. database.Query(PendingRequestsSql, row => row.GetString(0))];
        var subagents = database.Query(RunningSubagentsSql, row => new Subagent(row.GetString(0), row.GetString(1), row.GetString(2), row.Text(3),
            row.Time(4), row.Time(5), row.Text(6), row.Text(7)));
        var delegatingSince = subagents.GroupBy(s => s.ParentThread).ToDictionary(g => g.Key, g => g.Min(s => s.StartedAt));

        var agents = new Dictionary<string, AgentReading>();
        foreach (var run in database.Query(ActiveRunsSql, ReadActiveRun)) agents.TryAdd(run.Agent.Id, run);
        foreach (var subagent in subagents)
            if (ReadSubagent(subagent, delegatingSince) is { } helper) agents.TryAdd(helper.Agent.Id, helper);
        foreach (var ended in database.Query(RecentThreadsSql, row => ReadRecentThread(row, delegatingSince))) agents.TryAdd(ended.Agent.Id, ended);

        return ([.. agents.Values], database.Query(OpenCodeSessionsSql, row => row.GetString(0)).ToHashSet());
    }

    AgentReading ReadActiveRun(SqliteDataReader row)
    {
        var thread = row.GetString(0);
        var since = row.Time(3);
        var work = ReadWork(thread);
        var activity = row.GetString(2) == "waiting" ? Activity.Waiting : work.At < since ? Activity.Thinking : work.Activity;
        return Active(thread, row.GetString(1), row.Text(6) == "subagent", row.Text(5), row.Text(4), activity, since, work.At is { } at && at > since ? at : since);
    }

    AgentReading? ReadSubagent(Subagent subagent, Dictionary<string, DateTimeOffset?> delegatingSince)
    {
        var work = subagent.ChildThread is { } child ? ReadWork(child) : new(Activity.Thinking, subagent.UpdatedAt, false);
        var delegates = subagent.ChildThread is not null && delegatingSince.ContainsKey(subagent.ChildThread);
        var isWorkflowContainer = delegates && !work.HasWorkItems;
        return isWorkflowContainer ? null
            : Active(subagent.ChildThread ?? subagent.Id, subagent.Provider, true, subagent.Title, subagent.Model, work.Activity, subagent.StartedAt, work.At ?? subagent.UpdatedAt);
    }

    static AgentReading ReadRecentThread(SqliteDataReader row, Dictionary<string, DateTimeOffset?> delegatingSince)
    {
        var thread = row.GetString(0);
        var endedAt = row.Time(4) ?? row.Time(3);
        if (delegatingSince.TryGetValue(thread, out var since))
            return Active(thread, row.GetString(1), false, row.Text(6), row.Text(5), Activity.Delegating, since, endedAt);
        return new(NewAgent(thread, row.GetString(1), false, row.Text(6), row.Text(5), Activity.Idle, endedAt, endedAt),
            row.GetString(2) == "failed" ? AgentPhase.Failed : AgentPhase.Ended);
    }

    Work ReadWork(string thread)
    {
        var open = database.Query(OpenItemsSql, ReadItem, ("$thread", thread));
        var latest = database.Query(LatestItemSql, ReadItem, ("$thread", thread)).FirstOrDefault();
        var newest = open.Append(latest).Max(i => i?.At);
        if (threadsWaiting.Contains(thread) || open.Any(i => QuestionTypes.Contains(i.Type))) return new(Activity.Waiting, newest, true);
        if (latest is null) return new(Activity.Thinking, null, false);

        var running = open.FirstOrDefault(i => OpenWorkTypes.Contains(i.Type) && latest.At - i.At < LeftInBackgroundAfter);
        return new(ActivityOf(running ?? latest, running is not null), newest, latest.Type != "user_message");
    }

    static Item ReadItem(SqliteDataReader row) => new(row.GetString(0), row.Time(1)!.Value, row.Text(2));

    internal static string ActivityOf(string type, string? tool, bool running) => type switch
    {
        "command_execution" => Activity.Running,
        "file_change" => Activity.Coding,
        "file_search" => Activity.Reading,
        "web_search" => Activity.Searching,
        "assistant_message" => Activity.Writing,
        "subagent" => Activity.Delegating,
        "dynamic_tool" => ToolActivity.FromName(tool, running),
        _ => Activity.Thinking,
    };

    static string ActivityOf(Item item, bool running) => ActivityOf(item.Type, item.Tool, running);

    static AgentReading Active(string thread, string provider, bool helper, string? title, string? model, string activity, DateTimeOffset? since, DateTimeOffset? lastActiveAt) =>
        new(NewAgent(thread, provider, helper, title, model, activity, since, lastActiveAt), AgentPhase.Active);

    static Agent NewAgent(string thread, string provider, bool helper, string? title, string? model, string activity, DateTimeOffset? since, DateTimeOffset? lastActiveAt)
    {
        var (harness, name) = provider switch
        {
            "claudeAgent" => (Harness.Claude, "Claude"),
            "opencode" => (Harness.OpenCode, "OpenCode"),
            "antigravity" => (Harness.Antigravity, "Gemini"),
            _ => (Harness.Other, provider),
        };
        return new($"t3:{thread}", Hosts.Laptop, harness, helper ? $"{name} helper" : name, TitleGuard.Clean(title), ModelName.Short(model), activity, since, lastActiveAt);
    }
}
