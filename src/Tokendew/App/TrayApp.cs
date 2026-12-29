using System.Diagnostics;
using System.Text.Json;
using Tokendew.Collectors;
using Tokendew.State;

namespace Tokendew.App;

sealed class TrayApp : ApplicationContext
{
    static readonly Color PageColor = Color.FromArgb(0x1E, 0x2A, 0x2A);

    readonly Control ui = new();
    readonly ReadingStore store = new();
    readonly CollectorSet collectors;
    readonly StatePump pump;
    readonly PhoneSender phone;
    readonly NotifyIcon tray;
    readonly ToolStripMenuItem hideTitles, startWithWindows;
    readonly WebPane panelPane, farmPane;
    readonly PanelWindow panel;
    FarmWindow? farm;
    volatile Settings settings;
    volatile bool startsWithWindows;
    IReadOnlyDictionary<string, AlertRecord> sentAlerts;
    string? latestState;
    SproutMood? mood;

    public TrayApp(string? show, InstanceGate gate)
    {
        ui.CreateControl();
        settings = SettingsFile.Load(AppPaths.Settings);
        startsWithWindows = StartWithWindows.IsOn();
        sentAlerts = LoadSentAlerts();

        panelPane = new(@"panel/index.html", message => Handle(message, panel!), () => latestState) { BackColor = PageColor };
        farmPane = new(@"farm/index.html", message => Handle(message, farm!), () => latestState) { BackColor = PageColor };
        panel = new(panelPane) { Pinned = settings.PanelPinned };

        hideTitles = new("Hide task names", null, (_, _) => Apply(new(HideTitles: !settings.HideTitles))) { Checked = settings.HideTitles };
        startWithWindows = new("Start with Windows", null, (_, _) => Apply(new(StartWithWindows: !startsWithWindows))) { Checked = startsWithWindows };
        tray = new NotifyIcon { Text = "Tokendew", ContextMenuStrip = BuildMenu() };
        tray.MouseClick += (_, e) => { if (e.Button == MouseButtons.Left) panel.Toggle(); };
        tray.BalloonTipClicked += (_, _) => panel.ShowPanel();
        SetMood(SproutMood.Unknown);
        tray.Visible = true;

        collectors = new(store, () => settings.VpsTarget);
        pump = new(store, () => settings.Visible(startsWithWindows), () => panelPane.IsShown || farmPane.IsShown, (state, json) => OnUi(() => Publish(state, json)));
        phone = new(store, () => settings);
        panel.VisibleChanged += (_, _) => pump.PublishNow();
        gate.Listen(request => OnUi(() => Obey(request)));
        if (show is not null) OnUi(() => Obey(show));
    }

    ContextMenuStrip BuildMenu()
    {
        var menu = new ContextMenuStrip();
        menu.Items.AddRange(
        [
            new ToolStripMenuItem("Limits", null, (_, _) => panel.ShowPanel()),
            new ToolStripMenuItem("Farm", null, (_, _) => OpenFarm()),
            new ToolStripMenuItem("Refresh", null, (_, _) => Refresh()),
            new ToolStripSeparator(),
            hideTitles,
            startWithWindows,
            new ToolStripSeparator(),
            new ToolStripMenuItem("Open log folder", null, (_, _) => OpenLogFolder()),
            new ToolStripMenuItem("Quit", null, (_, _) => Quit()),
        ]);
        return menu;
    }

    void OnUi(Action action)
    {
        if (!ui.IsDisposed) ui.BeginInvoke(action);
    }

    void Obey(string request)
    {
        switch (request)
        {
            case InstanceGate.ShowFarm: OpenFarm(); break;
            case InstanceGate.Quit: Quit(); break;
            default: panel.ShowPanel(); break;
        }
    }

    void Handle(WebMessage message, Form sender)
    {
        switch (message)
        {
            case WebMessage.OpenFarm: OpenFarm(); break;
            case WebMessage.OpenPanel: panel.ShowPanel(); break;
            case WebMessage.Refresh: Refresh(); break;
            case WebMessage.SetSettings set: Apply(set.Patch); break;
            case WebMessage.Hide when sender == panel: panel.HidePanel(); break;
            case WebMessage.Hide: sender.Close(); break;
            case WebMessage.Drag when sender == panel: panel.StartMoving(); break;
        }
    }

    void OpenFarm()
    {
        if (farm is null)
        {
            farm = new(farmPane, settings.FarmBounds, bounds => Save(settings with { FarmBounds = bounds }));
            farm.VisibleChanged += (_, _) => pump.PublishNow();
        }
        farm.ShowFarm();
    }

    void Refresh()
    {
        collectors.Refresh();
        pump.PublishNow();
    }

    void Apply(SettingsPatch patch)
    {
        var target = settings.VpsTarget;
        if (patch.StartWithWindows is { } start && start != startsWithWindows)
        {
            StartWithWindows.Set(start);
            startsWithWindows = StartWithWindows.IsOn();
        }
        Save(settings.With(patch));
        hideTitles.Checked = settings.HideTitles;
        startWithWindows.Checked = startsWithWindows;
        if (panel.Pinned != settings.PanelPinned) panel.Pinned = settings.PanelPinned;
        if (settings.VpsTarget != target) collectors.ReconnectVps();
        pump.PublishNow();
    }

    void Save(Settings next)
    {
        if (next == settings) return;
        settings = next;
        try { SettingsFile.Save(AppPaths.Settings, next); }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException) { Log.Error("settings not saved", error); }
    }

    void Publish(FarmState state, string json)
    {
        latestState = json;
        panelPane.Push(json);
        farmPane.Push(json);
        SetMood(TrayStatus.MoodOf(state.Limits, settings.NotifyAt));
        var tooltip = TrayStatus.Tooltip(state.Limits);
        if (tray.Text != tooltip) tray.Text = tooltip;
        SendAlerts(state);
    }

    void SetMood(SproutMood next)
    {
        if (mood == next) return;
        mood = next;
        var old = tray.Icon;
        tray.Icon = SproutIcon.Create(next, SystemInformation.SmallIconSize.Width);
        old?.Dispose();
    }

    void SendAlerts(FarmState state)
    {
        var (messages, sent) = LimitAlerts.Plan(state.Limits, settings.NotifyAt, sentAlerts, state.Now);
        var changed = messages.Count > 0 || sent.Count != sentAlerts.Count;
        sentAlerts = sent;
        if (messages.Count > 0) tray.ShowBalloonTip(10_000, "Tokendew", string.Join("\n", messages), ToolTipIcon.Warning);
        if (!changed) return;
        try { AtomicFile.Write(AppPaths.Notified, JsonSerializer.Serialize(sent)); }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException) { Log.Error("sent alerts not saved", error); }
    }

    static IReadOnlyDictionary<string, AlertRecord> LoadSentAlerts()
    {
        if (!File.Exists(AppPaths.Notified)) return new Dictionary<string, AlertRecord>();
        try { return JsonSerializer.Deserialize<Dictionary<string, AlertRecord>>(File.ReadAllText(AppPaths.Notified)) ?? []; }
        catch (JsonException error)
        {
            Log.Error("sent alerts forgotten", error);
            return new Dictionary<string, AlertRecord>();
        }
    }

    static void OpenLogFolder()
    {
        Directory.CreateDirectory(AppPaths.Logs);
        using var explorer = Process.Start(new ProcessStartInfo(AppPaths.Logs) { UseShellExecute = true });
    }

    void Quit()
    {
        Log.Info("Quitting");
        try
        {
            tray.Visible = false;
            pump.Stop();
            phone.Dispose();
            farm?.Remember();
            panel.Hide();
            farm?.Hide();
            panelPane.Dispose();
            farmPane.Dispose();
            collectors.Dispose();
            tray.Dispose();
            ui.Dispose();
        }
        finally { ExitThread(); }
    }
}
