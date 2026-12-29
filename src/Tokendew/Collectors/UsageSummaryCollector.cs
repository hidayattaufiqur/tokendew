using System.Globalization;
using System.Text.Json;
using Tokendew.State;

namespace Tokendew.Collectors;

sealed class UsageSummaryCollector(ReadingStore store)
    : PollingCollector(Sources.Usage, store, TimeSpan.FromSeconds(20), "T3 Code's daily token totals could not be read")
{
    public const string FileName = "usage-summary-cache-v1.json";
    readonly string path = Path.Combine(AppPaths.T3UserData, FileName);
    DateTime readVersion;

    protected override void Collect(bool forced)
    {
        var version = File.GetLastWriteTimeUtc(path);
        if (version == readVersion && !forced) return;
        var usage = UsageSummaryParser.Parse(SharedFile.ReadAll(path), DateTimeOffset.UtcNow);
        Store.Update(r => r with { Usage = usage });
        readVersion = version;
    }
}

static class UsageSummaryParser
{
    static readonly Dictionary<string, string> Providers = new() { ["claude"] = "claude", ["antigravity"] = "gemini" };
    static readonly string[] TokenFields = ["uncachedInputTokens", "cachedInputTokens", "cacheCreationTokens", "outputTokens"];

    public static UsageHistory Parse(byte[] json, DateTimeOffset now)
    {
        using var document = JsonDocument.Parse(json);
        var latest = document.RootElement.GetProperty("entries").EnumerateArray().Select(e => e.GetProperty("summary"))
            .Where(s => CoversTheWeek(s, now)).Cast<JsonElement?>().MaxBy(s => s!.Value.GetProperty("readAt").GetDateTimeOffset());
        if (latest is not { } newest) throw new JsonException("The usage summary has no entry for the last 7 days");

        var days = new Dictionary<(DateOnly, string), UsageDay>();
        foreach (var bucket in newest.GetProperty("buckets").EnumerateArray())
        {
            if (!Providers.TryGetValue(bucket.GetProperty("provider").GetString()!, out var provider)) continue;
            var key = (Day(bucket.GetProperty("day")), provider);
            var sum = days.GetValueOrDefault(key, new(0, 0, 0));
            var totals = bucket.GetProperty("totals");
            days[key] = new(
                sum.Tokens + TokenFields.Sum(f => totals.TryGetProperty(f, out var count) ? count.GetInt64() : 0),
                sum.CostUsd + (bucket.TryGetProperty("costUsd", out var cost) && cost.ValueKind == JsonValueKind.Number ? cost.GetDouble() : 0),
                sum.Requests + (bucket.TryGetProperty("records", out var records) ? records.GetInt32() : 0));
        }
        return new(Day(newest.GetProperty("sinceDay")), Day(newest.GetProperty("untilDay")), days);
    }

    static bool CoversTheWeek(JsonElement summary, DateTimeOffset now) =>
        !summary.TryGetProperty("modelFilter", out _)
        && TimeZoneInfo.TryFindSystemTimeZoneById(summary.GetProperty("timeZone").GetString()!, out var zone)
        && zone.GetUtcOffset(now) == FarmCalendar.Zone.GetUtcOffset(now)
        && Day(summary.GetProperty("sinceDay")) <= FarmCalendar.DayOf(now).AddDays(1 - StateBuilder.HistoryDays);

    static DateOnly Day(JsonElement value) => DateOnly.ParseExact(value.GetString()!, "yyyy-MM-dd", CultureInfo.InvariantCulture);
}
