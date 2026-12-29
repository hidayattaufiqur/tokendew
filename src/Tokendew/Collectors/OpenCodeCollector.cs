using Microsoft.Data.Sqlite;
using Tokendew.State;

namespace Tokendew.Collectors;

sealed class OpenCodeCollector(ReadingStore store, string path)
    : PollingCollector(Sources.OpenCode, store, TimeSpan.FromSeconds(2), "The laptop's OpenCode history could not be read")
{
    static readonly TimeSpan History = TimeSpan.FromDays(35);
    static readonly TimeSpan LateCompletion = TimeSpan.FromHours(6);

    internal const string RequestsSql = """
        SELECT id, time_created, json_extract(data, '$.cost'),
               coalesce(json_extract(data, '$.tokens.input'), 0) + coalesce(json_extract(data, '$.tokens.output'), 0)
               + coalesce(json_extract(data, '$.tokens.reasoning'), 0) + coalesce(json_extract(data, '$.tokens.cache.read'), 0)
               + coalesce(json_extract(data, '$.tokens.cache.write'), 0)
        FROM session_message
        WHERE time_created > $since AND type = 'assistant' AND json_extract(data, '$.model.providerID') = 'commandcode'
          AND json_extract(data, '$.cost') IS NOT NULL
        """;

    internal const string SessionsSql = """
        SELECT id, parent_id, title, json_extract(model, '$.id'), time_updated, time_busy,
               time_busy IS NOT NULL AND (time_idle IS NULL OR time_busy > time_idle), idle_outcome, time_archived IS NOT NULL
        FROM session_v2 WHERE time_updated > $since
        """;

    internal const string LatestPartSql = """
        SELECT p.type, CASE WHEN p.type = 'tool' THEN json_extract(p.data, '$.name') END,
               CASE WHEN p.type = 'tool' THEN json_extract(p.data, '$.state.status') END, p.time_updated
        FROM session_part p
        WHERE p.message_id = (SELECT id FROM session_message WHERE session_id = $session AND type IN ('assistant', 'user') ORDER BY seq DESC LIMIT 1)
        ORDER BY p.ordinal DESC LIMIT 1
        """;

    readonly ReadOnlyDatabase database = new(path);
    readonly Dictionary<string, CommandCodeRequest> requests = [];

    protected override void Collect(bool forced)
    {
        if (!database.ChangedSinceLastRead() && !forced) return;
        var now = DateTimeOffset.UtcNow;
        var since = requests.Count == 0 ? now - History : now - LateCompletion;
        var (rows, sessions) = database.Read(session =>
            (session.Query(RequestsSql, ReadRequest, ("$since", since.ToUnixTimeMilliseconds())), ReadSessions(session, now)));
        foreach (var (id, request) in rows) requests[id] = request;
        foreach (var expired in requests.Where(r => r.Value.At < now - History).Select(r => r.Key).ToList()) requests.Remove(expired);

        // A forked session copies its parent's messages under new ids.
        var reading = new OpenCodeReading(sessions, [.. requests.Values.Distinct()]);
        Store.Update(r => r with { OpenCode = reading });
    }

    static (string Id, CommandCodeRequest Request) ReadRequest(SqliteDataReader row) =>
        (row.GetString(0), new(row.EpochMs(1)!.Value, row.GetDouble(2), row.GetInt64(3)));

    static List<OpenCodeSession> ReadSessions(DatabaseSession database, DateTimeOffset now)
    {
        var rows = database.Query(SessionsSql, row => new
        {
            Id = row.GetString(0), Parent = row.Text(1), Title = row.Text(2), Model = row.Text(3), Updated = row.EpochMs(4), Since = row.EpochMs(5),
            Busy = row.GetBoolean(6), Failed = row.Text(7) is "failed" or "error", Archived = row.GetBoolean(8),
        }, ("$since", (now - TimeSpan.FromDays(7)).ToUnixTimeMilliseconds()));
        var parents = rows.ToDictionary(r => r.Id, r => r.Parent);

        var sessions = new List<OpenCodeSession>();
        foreach (var row in rows)
        {
            var (activity, partAt) = row.Busy ? ReadActivity(database, row.Id) : (Activity.Idle, null);
            var lastActive = partAt > row.Updated ? partAt : row.Updated;
            var agent = new Agent($"opencode:{row.Id}", Hosts.Laptop, Harness.OpenCode, row.Parent is null ? "OpenCode" : "OpenCode helper",
                TitleGuard.Clean(row.Title), ModelName.Short(row.Model), activity, row.Busy ? row.Since : lastActive, lastActive);
            sessions.Add(new(Root(row.Id, parents), new(agent, row.Busy ? AgentPhase.Active : row.Failed ? AgentPhase.Failed : AgentPhase.Ended), row.Archived || row.Parent is not null));
        }
        return sessions;
    }

    static string Root(string id, Dictionary<string, string?> parents)
    {
        for (var depth = 0; depth < 20 && parents.GetValueOrDefault(id) is { } parent; depth++) id = parent;
        return id;
    }

    static (string Activity, DateTimeOffset? At) ReadActivity(DatabaseSession database, string session) =>
        database.Query(LatestPartSql, row => (row.GetString(0) switch
        {
            "tool" => ToolActivity.FromName(row.Text(1), row.Text(2) is not ("completed" or "error")),
            "text" => Activity.Writing,
            _ => Activity.Thinking,
        }, row.EpochMs(3)), ("$session", session)).DefaultIfEmpty((Activity.Thinking, null)).First();
}
