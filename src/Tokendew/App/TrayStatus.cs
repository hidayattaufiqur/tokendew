using System.Globalization;
using Tokendew.State;

namespace Tokendew.App;

enum SproutMood { Unknown, Fresh, Thirsty, Wilting }

static class TrayStatus
{
    const int MaxTooltip = 127;

    public static SproutMood MoodOf(IReadOnlyList<ProviderLimits> limits, int notifyAt)
    {
        var worst = limits.Where(l => l.Status != LimitStatus.Unavailable).SelectMany(l => l.Windows).Max(w => w.UsedPercent);
        return worst switch
        {
            null => SproutMood.Unknown,
            >= LimitAlerts.UrgentAt => SproutMood.Wilting,
            _ when worst >= notifyAt => SproutMood.Thirsty,
            _ => SproutMood.Fresh,
        };
    }

    public static string Tooltip(IReadOnlyList<ProviderLimits> limits)
    {
        var text = string.Join("\n", limits.Select(Line));
        return text.Length <= MaxTooltip ? text : text[..MaxTooltip];
    }

    static string Line(ProviderLimits limit)
    {
        var windows = limit.Windows.Where(w => w.UsedPercent is not null).Select(w => $"{Short(w)} {Math.Round(w.UsedPercent!.Value).ToString(CultureInfo.InvariantCulture)}%").ToList();
        return $"{limit.Name}: {(windows.Count == 0 ? "no data" : string.Join(" · ", windows))}";
    }

    static string Short(LimitWindow window) => window.DurationMins switch
    {
        300 => "5h",
        10080 => "week",
        >= 40000 => "month",
        _ => window.Label,
    };
}
