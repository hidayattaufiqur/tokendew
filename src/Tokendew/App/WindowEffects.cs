using System.Runtime.InteropServices;

namespace Tokendew.App;

static class WindowEffects
{
    const int CornerPreference = 33, RoundCorners = 2;
    const int NonClientLeftButtonDown = 0xA1, Caption = 2;

    public static void RoundTheCorners(Form window)
    {
        var preference = RoundCorners;
        var result = DwmSetWindowAttribute(window.Handle, CornerPreference, ref preference, sizeof(int));
        if (result != 0) Log.Info($"Rounded corners are not available (0x{result:X8})");
    }

    public static void StartMoving(Form window)
    {
        ReleaseCapture();
        SendMessage(window.Handle, NonClientLeftButtonDown, Caption, 0);
    }

    public static double ScaleOf(Screen screen)
    {
        var center = new Point(screen.Bounds.X + screen.Bounds.Width / 2, screen.Bounds.Y + screen.Bounds.Height / 2);
        return GetDpiForMonitor(MonitorFromPoint(center, 2), 0, out var dpi, out _) == 0 ? dpi / 96.0 : 1;
    }

    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(nint window, int attribute, ref int value, int size);

    [DllImport("user32.dll")]
    static extern bool ReleaseCapture();

    [DllImport("user32.dll", EntryPoint = "SendMessageW")]
    static extern nint SendMessage(nint window, int message, nint wParam, nint lParam);

    [DllImport("user32.dll")]
    static extern nint MonitorFromPoint(Point point, uint fallback);

    [DllImport("shcore.dll")]
    static extern int GetDpiForMonitor(nint monitor, int kind, out uint x, out uint y);
}
