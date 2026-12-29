using System.Text.Json;
using Tokendew.State;

namespace Tokendew.Collectors;

sealed class T3LimitsCollector(string source, string fileName, ReadingStore store, Func<Readings, T3Limits, Readings> apply)
    : PollingCollector(source, store, TimeSpan.FromSeconds(20), "T3 Code's saved limits could not be read")
{
    readonly string path = Path.Combine(AppPaths.T3Caches, fileName);
    DateTime readVersion;

    public string FileName => fileName;

    protected override void Collect(bool forced)
    {
        var version = File.GetLastWriteTimeUtc(path);
        if (version == readVersion && !forced) return;
        var bytes = SharedFile.ReadAll(path);
        try
        {
            if (T3LimitsParser.Parse(bytes) is not { } limits) throw new JsonException("The file has no usageLimits");
            Store.Update(r => apply(r, limits));
            readVersion = version;
        }
        finally
        {
            Array.Clear(bytes);
        }
    }
}

static class T3LimitsParser
{
    static readonly Dictionary<string, string> Labels = new() { ["five_hour"] = "5 hours", ["seven_day"] = "Weekly", ["gemini-weekly"] = "Weekly" };

    public static T3Limits? Parse(ReadOnlySpan<byte> json)
    {
        var reader = new Utf8JsonReader(json);
        T3Limits? limits = null;
        reader.Read();
        while (reader.Read() && reader.TokenType == JsonTokenType.PropertyName)
        {
            var isLimits = reader.ValueTextEquals("usageLimits"u8);
            reader.Read();
            if (isLimits && reader.TokenType == JsonTokenType.StartObject) limits = ReadLimits(ref reader);
            else reader.Skip();
        }
        return limits;
    }

    static T3Limits ReadLimits(ref Utf8JsonReader reader)
    {
        using var document = JsonDocument.ParseValue(ref reader);
        var root = document.RootElement;
        var windows = root.GetProperty("windows").EnumerateArray().Select(ReadWindow).ToList();
        string? note = root.TryGetProperty("unavailable", out var unavailable) && unavailable.ValueKind == JsonValueKind.Object
            ? unavailable.TryGetProperty("reason", out var reason) && reason.GetString() == "unsupported"
                ? "This account does not report its limits"
                : "T3 Code could not read these limits"
            : null;
        return new(root.GetProperty("checkedAt").GetDateTimeOffset(), windows, note);
    }

    static LimitWindow ReadWindow(JsonElement window)
    {
        var id = window.GetProperty("id").GetString()!;
        return new(id, Labels.GetValueOrDefault(id) ?? window.GetProperty("label").GetString()!, window.GetProperty("usedPercent").GetDouble(),
            window.TryGetProperty("resetsAt", out var resets) && resets.ValueKind == JsonValueKind.String ? resets.GetDateTimeOffset() : null,
            window.TryGetProperty("windowDurationMins", out var minutes) && minutes.ValueKind == JsonValueKind.Number ? minutes.GetInt32() : null);
    }
}
