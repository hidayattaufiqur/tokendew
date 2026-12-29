namespace Tokendew;

static class AppPaths
{
    static readonly string Home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
    static readonly string AppData = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Tokendew");

    public static readonly string Logs = Path.Combine(AppData, "logs");
    public static readonly string Settings = Path.Combine(AppData, "settings.json");
    public static readonly string Notified = Path.Combine(AppData, "notified.json");
    public static readonly string WebView2 = Path.Combine(AppData, "WebView2");
    public static readonly string Web = Path.Combine(AppContext.BaseDirectory, "web");
    public static readonly string VpsCollector = Path.Combine(AppContext.BaseDirectory, "collector", "vps_collector.py");
    public static readonly string Ssh = Path.Combine(Environment.SystemDirectory, "OpenSSH", "ssh.exe");

    public static readonly string T3Caches = Path.Combine(Home, ".t3", "caches");
    public static readonly string T3UserData = Path.Combine(Home, ".t3", "userdata");
    public static readonly string OpenCodeDatabase = Path.Combine(Home, ".local", "share", "opencode", "opencode.db");
}
