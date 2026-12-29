using System.Text.Json;
using Tokendew.State;

namespace Tokendew.Collectors;

abstract record VpsLine(IReadOnlyList<string> Failing)
{
    public sealed record Snapshot(IReadOnlyList<string> Failing, IReadOnlyList<Agent> Agents, IReadOnlyList<CrewReading> Crew, Quota? Quota, IReadOnlyList<CommandCodeRequest> Requests) : VpsLine(Failing);
    public sealed record Heartbeat(IReadOnlyList<string> Failing) : VpsLine(Failing);

    const int MaxAgents = 100;

    public Load? Load { get; init; }

    public static VpsLine Parse(string line)
    {
        using var document = JsonDocument.Parse(line);
        var root = document.RootElement;
        string[] failing = [.. root.GetProperty("failing").EnumerateArray().Select(s => Short(s.GetString()!))];
        var load = root.GetProperty("load") is { ValueKind: JsonValueKind.Object } values ? ReadLoad(values) : null;
        return root.GetProperty("type").GetString() switch
        {
            "snapshot" => ReadSnapshot(root, failing) with { Load = load },
            "heartbeat" => new Heartbeat(failing) { Load = load },
            var other => throw new JsonException($"Unknown line type '{Short(other ?? "")}'"),
        };
    }

    static Snapshot ReadSnapshot(JsonElement root, IReadOnlyList<string> failing)
    {
        var commandCode = root.GetProperty("commandcode");
        return new(failing,
            [.. root.GetProperty("agents").EnumerateArray().Take(MaxAgents).Select(ReadAgent)],
            [.. root.GetProperty("crew").EnumerateArray().Take(MaxAgents).Select(ReadCrewMember)],
            commandCode.GetProperty("quota") is { ValueKind: JsonValueKind.Object } quota ? ReadQuota(quota) : null,
            [.. commandCode.GetProperty("requests").EnumerateArray().Select(r => new CommandCodeRequest(Epoch(r[0])!.Value, r[1].GetDouble(), r[2].GetInt64()))]);
    }

    static Load ReadLoad(JsonElement load) => new Load(
        load.GetProperty("cpu") is { ValueKind: JsonValueKind.Number } cpu ? cpu.GetDouble() : null, load.GetProperty("cores").GetInt32(),
        ReadSpace(load.GetProperty("memory")), load.GetProperty("swap") is { ValueKind: JsonValueKind.Array } swap ? ReadSpace(swap) : null,
        ReadSpace(load.GetProperty("disk")), load.GetProperty("uptimeSeconds").GetInt64()).Checked();

    static Space ReadSpace(JsonElement space) => new(space[0].GetInt64(), space[1].GetInt64());

    static Agent ReadAgent(JsonElement agent)
    {
        var harness = agent.GetProperty("harness").GetString()!;
        var activity = agent.GetProperty("activity").GetString()!;
        return new(agent.GetProperty("id").GetString()!, Hosts.Vps,
            Harness.All.Contains(harness) ? harness : Harness.Other,
            Short(agent.GetProperty("name").GetString()!), TitleGuard.Clean(agent.GetProperty("title").GetString()), ModelName.Short(agent.GetProperty("model").GetString()),
            Activity.All.Contains(activity) ? activity : Activity.Thinking,
            Epoch(agent.GetProperty("since")), Epoch(agent.GetProperty("lastActiveAt")));
    }

    static CrewReading ReadCrewMember(JsonElement member) => new(Short(member.GetProperty("name").GetString()!),
        member.GetProperty("tokens") is { ValueKind: JsonValueKind.Array } buckets ? [.. buckets.EnumerateArray().Select(b => new TokenBucket(Epoch(b[0])!.Value, b[1].GetInt64()))] : null);

    static Quota ReadQuota(JsonElement quota) => new(Epoch(quota.GetProperty("generatedAt"))!.Value,
        [.. quota.GetProperty("windows").EnumerateArray().Select(w => new QuotaWindow(w.GetProperty("id").GetString()!, w.GetProperty("used").GetDouble(),
            w.GetProperty("total") is { ValueKind: JsonValueKind.Number } total ? total.GetDouble() : null, Epoch(w.GetProperty("resetsAt"))))]);

    static DateTimeOffset? Epoch(JsonElement seconds) =>
        seconds.ValueKind == JsonValueKind.Number ? DateTimeOffset.FromUnixTimeMilliseconds((long)(seconds.GetDouble() * 1000)) : null;

    static string Short(string text) => text.Length <= 120 ? text : text[..120];
}
