using System.Text.Json;
using Tokendew.State;

namespace Tokendew.App;

abstract record WebMessage
{
    public sealed record Ready : WebMessage;
    public sealed record OpenFarm : WebMessage;
    public sealed record OpenPanel : WebMessage;
    public sealed record Hide : WebMessage;
    public sealed record Drag : WebMessage;
    public sealed record Refresh : WebMessage;
    public sealed record SetSettings(SettingsPatch Patch) : WebMessage;

    const int MaxLength = 4096;

    public static WebMessage? Parse(string json, out string problem)
    {
        problem = "";
        if (json.Length > MaxLength) problem = "too long";
        else
        {
            try
            {
                using var document = JsonDocument.Parse(json);
                return Read(document.RootElement, ref problem);
            }
            catch (JsonException) { problem = "not JSON"; }
        }
        return null;
    }

    static WebMessage? Read(JsonElement root, ref string problem)
    {
        var type = root.ValueKind == JsonValueKind.Object && root.TryGetProperty("type", out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;
        switch (type)
        {
            case "ready": return new Ready();
            case "openFarm": return new OpenFarm();
            case "openPanel": return new OpenPanel();
            case "hide": return new Hide();
            case "drag": return new Drag();
            case "refresh": return new Refresh();
            case "setSettings" when root.TryGetProperty("settings", out var settings) && settings.ValueKind == JsonValueKind.Object:
                return ReadPatch(settings, ref problem) is { } patch ? new SetSettings(patch) : null;
            default:
                problem = "unknown type";
                return null;
        }
    }

    static SettingsPatch? ReadPatch(JsonElement settings, ref string problem)
    {
        var patch = new SettingsPatch();
        foreach (var setting in settings.EnumerateObject())
        {
            var value = setting.Value;
            var next = setting.Name switch
            {
                "vpsTarget" when value.ValueKind == JsonValueKind.String && Settings.IsValidVpsTarget(value.GetString()!) => patch with { VpsTarget = value.GetString() },
                "notifyAt" when value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out var percent) && VisibleSettings.IsValidNotifyAt(percent) => patch with { NotifyAt = percent },
                "phoneUrl" when value.ValueKind == JsonValueKind.String && Settings.IsValidPhoneUrl(value.GetString()!) => patch with { PhoneUrl = value.GetString() },
                "hideTitles" when IsBool(value) => patch with { HideTitles = value.GetBoolean() },
                "panelPinned" when IsBool(value) => patch with { PanelPinned = value.GetBoolean() },
                "startWithWindows" when IsBool(value) => patch with { StartWithWindows = value.GetBoolean() },
                _ => null,
            };
            if (next is null)
            {
                problem = "invalid setting";
                return null;
            }
            patch = next;
        }
        return patch;
    }

    static bool IsBool(JsonElement value) => value.ValueKind is JsonValueKind.True or JsonValueKind.False;
}
