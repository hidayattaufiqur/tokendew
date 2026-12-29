using Tokendew.State;

namespace Tokendew.App;

record AlertRecord(int Level, DateTimeOffset Until);

static class LimitAlerts
{
    public const int UrgentAt = 95;
    static readonly TimeSpan ResetJitter = TimeSpan.FromHours(1);

    public static (IReadOnlyList<string> Messages, IReadOnlyDictionary<string, AlertRecord> Sent) Plan(
        IReadOnlyList<ProviderLimits> limits, int notifyAt, IReadOnlyDictionary<string, AlertRecord> sent, DateTimeOffset now)
    {
        var next = sent.Where(s => s.Value.Until > now).ToDictionary();
        var messages = new List<string>();
        var urgentAt = Math.Max(UrgentAt, notifyAt);
        foreach (var limit in limits.Where(l => l.Status == LimitStatus.Ok))
            foreach (var window in limit.Windows)
            {
                if (window.UsedPercent is not { } used) continue;
                var level = used >= urgentAt ? urgentAt : used >= notifyAt ? notifyAt : 0;
                var key = $"{limit.Id}/{window.Id}";
                if (level == 0 || (next.TryGetValue(key, out var record) && record.Level >= level && !(window.ResetsAt - record.Until > ResetJitter))) continue;
                next[key] = new(level, window.ResetsAt ?? now.AddMinutes(window.DurationMins ?? 300));
                messages.Add($"{limit.Name}, {window.Label}: {used:0.#}% used" + (window.ResetsAt is { } at ? $", resets {FarmCalendar.Local(at):ddd HH:mm}" : ""));
            }
        return (messages, next);
    }
}
