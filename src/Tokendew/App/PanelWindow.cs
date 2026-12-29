using System.ComponentModel;

namespace Tokendew.App;

sealed class PanelWindow : Form
{
    static readonly Size LogicalSize = new(400, 685);
    const int LogicalMargin = 12, ToolWindow = 0x80, DropShadow = 0x20000;
    static readonly TimeSpan ReopenGuard = TimeSpan.FromMilliseconds(300);

    readonly WebPane pane;
    DateTime lostFocusAt;
    bool pinned;
    bool wasMoved;
    bool isMoving, isPlacing;

    public PanelWindow(WebPane pane)
    {
        this.pane = pane;
        Text = "Tokendew limits";
        FormBorderStyle = FormBorderStyle.None;
        AutoScaleMode = AutoScaleMode.None;
        StartPosition = FormStartPosition.Manual;
        ShowInTaskbar = false;
        BackColor = pane.BackColor;
        pane.Dock = DockStyle.Fill;
        Controls.Add(pane);
    }

    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    public bool Pinned
    {
        get => pinned;
        set
        {
            pinned = value;
            TopMost = value;
            if (!value) wasMoved = false;
        }
    }

    protected override CreateParams CreateParams
    {
        get
        {
            var parameters = base.CreateParams;
            parameters.ExStyle |= ToolWindow;
            parameters.ClassStyle |= DropShadow;
            return parameters;
        }
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        WindowEffects.RoundTheCorners(this);
    }

    public void Toggle()
    {
        if (Visible) HidePanel();
        else if (DateTime.UtcNow - lostFocusAt > ReopenGuard) ShowPanel();
    }

    public async void ShowPanel()
    {
        var canStay = wasMoved && Screen.AllScreens.Any(s => s.WorkingArea.Contains(Bounds));
        ShowAt(canStay ? Bounds : CornerOf(Screen.PrimaryScreen!));
        Activate();
        await pane.SetShown(true);
    }

    internal void ShowAt(Rectangle bounds)
    {
        isPlacing = true;
        Bounds = bounds;
        Show();
        isPlacing = false;
    }

    public async void HidePanel()
    {
        if (!Visible) return;
        // WinForms does not tell a child that its parent was hidden, and WebView2 refuses to suspend while it thinks it is visible.
        var resting = pane.SetShown(false);
        Hide();
        await resting;
    }

    public void StartMoving()
    {
        var before = Location;
        isMoving = true;
        WindowEffects.StartMoving(this);
        isMoving = false;
        wasMoved |= Location != before;
    }

    static Rectangle CornerOf(Screen screen)
    {
        var scale = WindowEffects.ScaleOf(screen);
        var area = screen.WorkingArea;
        area.Inflate(-(int)(LogicalMargin * scale), -(int)(LogicalMargin * scale));
        var size = new Size(Math.Min(area.Width, (int)(LogicalSize.Width * scale)), Math.Min(area.Height, (int)(LogicalSize.Height * scale)));
        return new(area.Right - size.Width, area.Bottom - size.Height, size.Width, size.Height);
    }

    protected override void OnDpiChanged(DpiChangedEventArgs e)
    {
        // CornerOf already sized the panel for the monitor it moves to.
        e.Cancel = isPlacing;
        base.OnDpiChanged(e);
    }

    protected override void OnDeactivate(EventArgs e)
    {
        base.OnDeactivate(e);
        if (pinned || isMoving || !Visible) return;
        lostFocusAt = DateTime.UtcNow;
        HidePanel();
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (e.CloseReason != CloseReason.WindowsShutDown)
        {
            e.Cancel = true;
            HidePanel();
        }
        base.OnFormClosing(e);
    }
}
