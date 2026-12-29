using Microsoft.Win32;

namespace Tokendew.App;

static class StartWithWindows
{
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run", ValueName = "Tokendew";

    public static bool IsOn()
    {
        using var key = Registry.CurrentUser.OpenSubKey(RunKey);
        return StartsThisApp(key?.GetValue(ValueName));
    }

    internal static bool StartsThisApp(object? command) =>
        command is string text && text.Trim('"').Equals(Environment.ProcessPath, StringComparison.OrdinalIgnoreCase);

    public static void Set(bool on)
    {
        using var key = Registry.CurrentUser.CreateSubKey(RunKey);
        if (on) key.SetValue(ValueName, $"\"{Environment.ProcessPath}\"");
        else key.DeleteValue(ValueName, throwOnMissingValue: false);
        Log.Info($"Start with Windows turned {(on ? "on" : "off")}");
    }
}
