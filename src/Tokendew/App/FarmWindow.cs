namespace Tokendew.App;

sealed class FarmWindow : Form
{
    static readonly Size LogicalSize = new(1024, 700), LogicalMinimum = new(720, 480);
    readonly WebPane pane;
    readonly Action<WindowBounds> remember;
    bool isMinimized, isPlacing;

    public FarmWindow(WebPane pane, WindowBounds? remembered, Action<WindowBounds> remember)
    {
        this.pane = pane;
        this.remember = remember;
        Text = "Tokendew";
        AutoScaleMode = AutoScaleMode.None;
        StartPosition = FormStartPosition.Manual;
        BackColor = pane.BackColor;
        Icon = SproutIcon.Create(SproutMood.Fresh, 32);
        pane.Dock = DockStyle.Fill;
        Controls.Add(pane);

        Bounds = Place(remembered);
        MinimumSize = Scaled(LogicalMinimum, WindowEffects.ScaleOf(Screen.FromRectangle(Bounds)));
        if (remembered?.Maximized == true) WindowState = FormWindowState.Maximized;
    }

    static Rectangle Place(WindowBounds? remembered)
    {
        var primary = Screen.PrimaryScreen!;
        return Place(remembered, [.. Screen.AllScreens.Select(s => s.WorkingArea)], primary.WorkingArea, WindowEffects.ScaleOf(primary));
    }

    internal static Rectangle Place(WindowBounds? remembered, IReadOnlyList<Rectangle> screens, Rectangle primary, double primaryScale)
    {
        if (remembered is { Width: > 0, Height: > 0 })
        {
            var bounds = new Rectangle(remembered.X, remembered.Y, remembered.Width, remembered.Height);
            var home = screens.MaxBy(s => Area(Rectangle.Intersect(s, bounds)));
            if (Area(Rectangle.Intersect(home, bounds)) > 0) return FitInside(bounds, home);
        }
        var size = Scaled(LogicalSize, primaryScale);
        return FitInside(new(primary.X + (primary.Width - size.Width) / 2, primary.Y + (primary.Height - size.Height) / 2, size.Width, size.Height), primary);
    }

    static Rectangle FitInside(Rectangle bounds, Rectangle area)
    {
        var width = Math.Min(bounds.Width, area.Width);
        var height = Math.Min(bounds.Height, area.Height);
        return new(Math.Clamp(bounds.X, area.X, area.Right - width), Math.Clamp(bounds.Y, area.Y, area.Bottom - height), width, height);
    }

    static long Area(Rectangle rectangle) => (long)rectangle.Width * rectangle.Height;

    static Size Scaled(Size size, double scale) => new((int)(size.Width * scale), (int)(size.Height * scale));

    public async void ShowFarm()
    {
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        if (!Visible) ReturnToAMonitor();
        isPlacing = true;
        Show();
        isPlacing = false;
        Activate();
        await pane.SetShown(true);
    }

    internal void ReturnToAMonitor()
    {
        var bounds = Place(CurrentBounds);
        if (bounds == NormalBounds) return;
        var state = WindowState;
        WindowState = FormWindowState.Normal;
        isPlacing = true;
        Bounds = bounds;
        isPlacing = false;
        WindowState = state;
    }

    Rectangle NormalBounds => WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;

    WindowBounds CurrentBounds => new(NormalBounds.X, NormalBounds.Y, NormalBounds.Width, NormalBounds.Height, WindowState == FormWindowState.Maximized);

    async void HideFarm()
    {
        Remember();
        // WinForms does not tell a child that its parent was hidden, and WebView2 refuses to suspend while it thinks it is visible.
        var resting = pane.SetShown(false);
        Hide();
        await resting;
    }

    public void Remember()
    {
        if (Visible) remember(CurrentBounds);
    }

    protected override async void OnSizeChanged(EventArgs e)
    {
        base.OnSizeChanged(e);
        var minimized = WindowState == FormWindowState.Minimized;
        if (!Visible || minimized == isMinimized) return;
        isMinimized = minimized;
        await pane.SetShown(!minimized);
    }

    protected override void OnDpiChanged(DpiChangedEventArgs e)
    {
        MinimumSize = Scaled(LogicalMinimum, e.DeviceDpiNew / 96.0);
        // Place already sized the window for the monitor it moves to.
        e.Cancel = isPlacing;
        base.OnDpiChanged(e);
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (e.CloseReason != CloseReason.WindowsShutDown)
        {
            e.Cancel = true;
            HideFarm();
        }
        base.OnFormClosing(e);
    }
}
