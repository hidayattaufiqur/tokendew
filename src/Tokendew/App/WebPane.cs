using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Tokendew.App;

sealed class WebPane(string page, Action<WebMessage> onMessage, Func<string?> latestState) : UserControl
{
    const string HostName = "tokendew.app.local";
    const string Origin = $"https://{HostName}/";
    static Task<CoreWebView2Environment>? sharedEnvironment;

    WebView2? view;
    bool ready;
    volatile bool shown;

    public bool IsShown => shown;

    public async Task SetShown(bool show)
    {
        shown = show;
        try
        {
            if (show) await Wake();
            else await Rest();
        }
        catch (WebView2RuntimeNotFoundException error)
        {
            Fail(error, "Tokendew needs the Microsoft Edge WebView2 Runtime.\n\nInstall it from Microsoft, then open this window again.");
        }
        catch (Exception error) when (error is InvalidOperationException or System.Runtime.InteropServices.COMException or IOException or UnauthorizedAccessException)
        {
            Fail(error, "This window could not start.\n\nThe log folder in the tray menu has the details.");
        }
    }

    public void Push(string state)
    {
        if (shown && ready) view?.CoreWebView2?.PostWebMessageAsJson(state);
    }

    async Task Wake()
    {
        if (view is null) await Create();
        if (!shown)
        {
            await Rest();
            return;
        }
        if (view?.CoreWebView2 is not { } core) return;
        view.Visible = true;
        core.Resume();
        core.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Normal;
        if (latestState() is { } state) Push(state);
    }

    async Task Rest()
    {
        if (view?.CoreWebView2 is not { } core) return;
        view.Visible = false;
        core.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Low;
        if (!await core.TrySuspendAsync() && !shown) Log.Info($"{page} could not be suspended");
    }

    async Task Create()
    {
        ready = false;
        foreach (Control old in Controls.Cast<Control>().ToList()) old.Dispose();
        view = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = BackColor, AllowExternalDrop = false };
        Controls.Add(view);
        await view.EnsureCoreWebView2Async(await SharedEnvironment());
        LockDown(view.CoreWebView2);
        view.CoreWebView2.SetVirtualHostNameToFolderMapping(HostName, AppPaths.Web, CoreWebView2HostResourceAccessKind.DenyCors);
        BlockOtherAddresses(view.CoreWebView2);
        view.CoreWebView2.Navigate(Origin + page);
    }

    void BlockOtherAddresses(CoreWebView2 core)
    {
        core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
        core.WebResourceRequested += (_, e) =>
        {
            if (!IsOwnPage(e.Request.Uri))
                e.Response = core.Environment.CreateWebResourceResponse(null, 403, "Blocked", "");
        };
    }

    static async Task<CoreWebView2Environment> SharedEnvironment()
    {
        sharedEnvironment ??= CoreWebView2Environment.CreateAsync(null, AppPaths.WebView2);
        try { return await sharedEnvironment; }
        catch
        {
            sharedEnvironment = null;
            throw;
        }
    }

    void LockDown(CoreWebView2 core)
    {
#if DEBUG
        const bool allowDevTools = true;
#else
        const bool allowDevTools = false;
#endif
        var settings = core.Settings;
        settings.AreDevToolsEnabled = allowDevTools;
        settings.AreBrowserAcceleratorKeysEnabled = allowDevTools;
        settings.AreDefaultContextMenusEnabled = allowDevTools;
        settings.AreDefaultScriptDialogsEnabled = false;
        settings.AreHostObjectsAllowed = false;
        settings.IsStatusBarEnabled = false;
        settings.IsZoomControlEnabled = false;
        settings.IsPinchZoomEnabled = false;
        settings.IsSwipeNavigationEnabled = false;
        settings.IsGeneralAutofillEnabled = false;
        settings.IsPasswordAutosaveEnabled = false;

        core.NavigationStarting += (_, e) => e.Cancel = !IsOwnPage(e.Uri);
        core.FrameNavigationStarting += (_, e) => e.Cancel = !IsOwnPage(e.Uri);
        core.NewWindowRequested += (_, e) => e.Handled = true;
        core.DownloadStarting += (_, e) => e.Cancel = true;
        core.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
        core.ProcessFailed += (_, e) => BeginInvoke(() => Recover(e.ProcessFailedKind));
        core.WebMessageReceived += (_, e) => Receive(e);
        core.NavigationCompleted += (_, e) => { if (!e.IsSuccess) Log.Info($"{page} did not load: {e.WebErrorStatus}"); };
    }

    static bool IsOwnPage(string uri)
    {
        var allowed = uri.StartsWith(Origin, StringComparison.Ordinal);
        if (!allowed) Log.Info("Blocked a request to another address");
        return allowed;
    }

    void Receive(CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!e.Source.StartsWith(Origin, StringComparison.Ordinal)) return;
        var message = WebMessage.Parse(e.WebMessageAsJson, out var problem);
        if (message is null)
        {
            Log.Info($"Ignored a message from {page}: {problem}");
            return;
        }
        if (message is WebMessage.Ready)
        {
            ready = true;
            if (latestState() is { } state) Push(state);
        }
        BeginInvoke(() => onMessage(message));
    }

    async void Recover(CoreWebView2ProcessFailedKind kind)
    {
        Log.Info($"{page}: {kind}");
        if (kind is CoreWebView2ProcessFailedKind.RenderProcessExited or CoreWebView2ProcessFailedKind.RenderProcessUnresponsive)
        {
            ready = false;
            view?.CoreWebView2?.Reload();
        }
        else if (kind == CoreWebView2ProcessFailedKind.BrowserProcessExited)
        {
            view?.Dispose();
            view = null;
            sharedEnvironment = null;
            if (shown) await SetShown(true);
        }
    }

    void Fail(Exception error, string message)
    {
        Log.Error(page, error);
        view?.Dispose();
        view = null;
        Controls.Clear();
        Controls.Add(new Label { Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter, Text = message, Padding = new Padding(24), Font = new Font("Segoe UI", 10) });
    }
}
