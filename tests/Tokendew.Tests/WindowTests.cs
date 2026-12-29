using System.Runtime.InteropServices;
using Tokendew.App;

namespace Tokendew.Tests;

public class WindowTests
{
    const int DpiChanged = 0x02E0;

    static void OnWindowThread(Action test)
    {
        Exception? failure = null;
        var thread = new Thread(() =>
        {
            try { test(); }
            catch (Exception error) { failure = error; }
        });
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        thread.Join();
        if (failure is not null) throw new InvalidOperationException("The window test failed", failure);
    }

    static WebPane Pane() => new("panel/index.html", _ => { }, () => null);

    static void ReportDpi(Form window, int dpi, Rectangle suggested)
    {
        var bounds = new Bounds(suggested.Left, suggested.Top, suggested.Right, suggested.Bottom);
        SendMessage(window.Handle, DpiChanged, dpi << 16 | dpi, ref bounds);
    }

    [Fact]
    public void The_panel_is_sized_once_when_it_is_placed_on_a_monitor_with_another_scale() => OnWindowThread(() =>
    {
        using var panel = new PanelWindow(Pane());
        Rectangle placed = new(-9000, -9000, 600, 930), dragged = new(-9000, -9000, 400, 620);
        _ = panel.Handle;
        var reported = false;
        panel.LocationChanged += (_, _) =>
        {
            if (reported) return;
            reported = true;
            ReportDpi(panel, 144, new(-9000, -9000, 900, 1395));
        };
        panel.ShowAt(placed);
        Assert.True(reported);
        Assert.Equal(placed, panel.Bounds);
        ReportDpi(panel, 96, dragged);
        Assert.Equal(dragged, panel.Bounds);
    });

    [Fact]
    public void A_farm_window_whose_monitor_was_unplugged_comes_back_to_one_that_exists() => OnWindowThread(() =>
    {
        foreach (var maximized in new[] { false, true })
        {
            using var farm = new FarmWindow(Pane(), null, _ => { });
            var home = farm.Bounds;
            _ = farm.Handle;
            farm.Bounds = new(-9000, -9000, 800, 600);
            if (maximized) farm.WindowState = FormWindowState.Maximized;
            var reported = false;
            farm.LocationChanged += (_, _) =>
            {
                if (reported || farm.Left != home.Left) return;
                reported = true;
                ReportDpi(farm, 120, new(home.Location, home.Size * 2));
            };
            farm.ReturnToAMonitor();
            Assert.True(reported);
            Assert.Equal(maximized, farm.WindowState == FormWindowState.Maximized);
            Assert.Equal(home, maximized ? farm.RestoreBounds : farm.Bounds);
        }
    });

    [StructLayout(LayoutKind.Sequential)]
    record struct Bounds(int Left, int Top, int Right, int Bottom);

    [DllImport("user32.dll", EntryPoint = "SendMessageW")]
    static extern nint SendMessage(nint window, int message, nint wParam, ref Bounds suggested);
}
