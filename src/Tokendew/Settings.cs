using System.Text.Json;
using System.Text.RegularExpressions;
using Tokendew.State;

namespace Tokendew;

record WindowBounds(int X, int Y, int Width, int Height, bool Maximized);

record SettingsPatch(string? VpsTarget = null, bool? HideTitles = null, bool? PanelPinned = null, int? NotifyAt = null, bool? StartWithWindows = null, string? PhoneUrl = null);

partial record Settings
{
    public string VpsTarget { get; init; } = "";
    public bool HideTitles { get; init; }
    public bool PanelPinned { get; init; }
    public int NotifyAt { get; init; } = 80;
    public string PhoneUrl { get; init; } = "";
    public WindowBounds? FarmBounds { get; init; }

    public VisibleSettings Visible(bool startWithWindows) => new(VpsTarget, HideTitles, PanelPinned, NotifyAt, startWithWindows, PhoneUrl);

    public Settings With(SettingsPatch patch) => this with
    {
        VpsTarget = patch.VpsTarget ?? VpsTarget,
        HideTitles = patch.HideTitles ?? HideTitles,
        PanelPinned = patch.PanelPinned ?? PanelPinned,
        NotifyAt = patch.NotifyAt ?? NotifyAt,
        PhoneUrl = patch.PhoneUrl ?? PhoneUrl,
    };

    public static bool IsValidVpsTarget(string target) => VpsTargetPattern().IsMatch(target);

    public static bool IsValidPhoneUrl(string address) => address == "" || PhoneUrlPattern().IsMatch(address);

    [GeneratedRegex(@"\A[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}@[A-Za-z0-9][A-Za-z0-9.-]{0,252}\z")]
    private static partial Regex VpsTargetPattern();

    [GeneratedRegex(@"\Ahttps:\/\/([A-Za-z0-9][A-Za-z0-9-]{0,62}\.){1,4}ts\.net(:([1-9][0-9]{0,3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5]))?\z")]
    private static partial Regex PhoneUrlPattern();
}

static class SettingsFile
{
    static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    public static Settings Load(string path)
    {
        if (!File.Exists(path)) return new();
        try
        {
            var settings = JsonSerializer.Deserialize<Settings>(File.ReadAllText(path), Options) ?? throw new JsonException("The file is empty");
            if (settings.VpsTarget != "" && !Settings.IsValidVpsTarget(settings.VpsTarget)) throw new JsonException("vpsTarget is not user@host");
            if (!VisibleSettings.IsValidNotifyAt(settings.NotifyAt)) throw new JsonException("notifyAt is not a percentage");
            if (!Settings.IsValidPhoneUrl(settings.PhoneUrl)) throw new JsonException("phoneUrl is not https://<name>.ts.net");
            return settings;
        }
        catch (Exception error) when (error is JsonException or ArgumentNullException)
        {
            var aside = Path.ChangeExtension(path, ".broken.json");
            File.Move(path, aside, overwrite: true);
            Log.Error($"Settings were reset, the old file is {Path.GetFileName(aside)}", error);
            return new();
        }
    }

    public static void Save(string path, Settings settings) => AtomicFile.Write(path, JsonSerializer.Serialize(settings, Options));
}
