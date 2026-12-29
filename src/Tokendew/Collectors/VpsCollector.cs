using System.Diagnostics;
using System.Text;
using Tokendew.App;
using Tokendew.State;

namespace Tokendew.Collectors;

sealed class VpsCollector(ReadingStore store, Func<string> target, KillOnCloseJob job, string sshPath)
{
    static readonly TimeSpan Silence = TimeSpan.FromSeconds(45);
    static readonly string[] SourcesWithoutSpend = ["kanban", "quota"];

    readonly WakeSignal wake = new();
    readonly List<CommandCodeRequest> received = [];
    IReadOnlyList<CommandCodeRequest> earlier = [];
    IReadOnlyList<string> failing = [];
    CancellationTokenSource? connection;
    bool receivedSnapshot;

    public void Wake() => wake.Set();

    public void Reconnect()
    {
        connection?.Cancel();
        Wake();
    }

    public Task Run(CancellationToken stop) => Task.Run(async () =>
    {
        var backoff = Backoff.Start;
        while (!stop.IsCancellationRequested)
        {
            receivedSnapshot = false;
            string note;
            try { note = await ConnectOnce(stop); }
            catch (Exception error)
            {
                Log.Error("vps", error);
                note = "The VPS collector sent something unexpected";
            }
            if (stop.IsCancellationRequested) return;
            store.Update(r => r with { Vps = r.Vps with { Connected = false, Note = note } });
            if (receivedSnapshot) backoff = Backoff.Start;
            Log.Info($"vps: {note}; next try in {backoff.TotalSeconds:0} s");
            try { if (await wake.WaitAsync(backoff, stop)) backoff = Backoff.Start; else backoff = Backoff.Next(backoff); }
            catch (OperationCanceledException) { return; }
        }
    }, CancellationToken.None);

    async Task<string> ConnectOnce(CancellationToken stop)
    {
        var host = target();
        if (!Settings.IsValidVpsTarget(host)) return "No VPS is set up";
        if (!File.Exists(sshPath)) return "Windows OpenSSH is not installed";
        if (!File.Exists(AppPaths.VpsCollector)) return "The VPS collector script is missing";

        using var current = connection = CancellationTokenSource.CreateLinkedTokenSource(stop);
        using var ssh = new Process { StartInfo = SshCommand(host) };
        Task<string>? errors = null;
        try
        {
            ssh.Start();
            job.Add(ssh);
            errors = ssh.StandardError.ReadToEndAsync(CancellationToken.None);
            await SendScript(ssh.StandardInput, current.Token);
            await ReadLines(ssh.StandardOutput, current.Token);
        }
        catch (OperationCanceledException) when (current.IsCancellationRequested) { return "Reconnecting to the VPS"; }
        catch (TimeoutException) { return "The VPS went quiet"; }
        catch (IOException error) { Log.Error("vps", error); }
        finally
        {
            connection = null;
            if (errors is not null) Stop(ssh);
        }
        var complaint = errors is null ? "" : await errors;
        if (complaint.Length > 0) Log.Info($"vps ssh said: {complaint[..Math.Min(300, complaint.Length)]}");
        return FriendlyNote(complaint);
    }

    ProcessStartInfo SshCommand(string host)
    {
        var start = new ProcessStartInfo(sshPath)
        {
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8,
        };
        string[] arguments = ["-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=3", host, "python3", "-u", "-"];
        foreach (var argument in arguments) start.ArgumentList.Add(argument);
        return start;
    }

    static async Task SendScript(StreamWriter input, CancellationToken stop)
    {
        var script = (await File.ReadAllTextAsync(AppPaths.VpsCollector, stop)).ReplaceLineEndings("\n");
        await input.BaseStream.WriteAsync(Encoding.UTF8.GetBytes(script), stop);
        input.Close();
    }

    async Task ReadLines(StreamReader output, CancellationToken stop)
    {
        while (await output.ReadLineAsync(stop).AsTask().WaitAsync(Silence, stop) is { } line)
            if (line.Length > 0) Apply(VpsLine.Parse(line));
    }

    internal void Apply(VpsLine line)
    {
        var now = DateTimeOffset.UtcNow;
        if (!line.Failing.SequenceEqual(failing)) Log.Info($"vps sources failing: {(line.Failing.Count == 0 ? "none" : string.Join(", ", line.Failing))}");
        failing = line.Failing;
        var note = failing.Count == 0 ? null : $"Not readable on the VPS: {string.Join(", ", failing)}";
        var spendIsComplete = failing.All(SourcesWithoutSpend.Contains);

        if (line is VpsLine.Snapshot snapshot)
        {
            if (!receivedSnapshot)
            {
                Log.Info($"vps: connected, {snapshot.Agents.Count} agents, {snapshot.Requests.Count} requests");
                receivedSnapshot = true;
                received.Clear();
                earlier = store.Current.Vps.Requests;
            }
            received.AddRange(snapshot.Requests);
            // A connection that opens without one of the spend sources lacks rows that the connection before it had.
            if (spendIsComplete) earlier = [];
            CommandCodeRequest[] requests = earlier.Count == 0 ? [.. received] : [.. earlier.Union(received)];
            store.Update(r => r with
            {
                Vps = new(true, note, now, spendIsComplete ? now : r.Vps.SpendCompleteAt, snapshot.Agents, snapshot.Quota ?? r.Vps.Quota, requests) { Crew = snapshot.Crew },
            });
        }
        else if (receivedSnapshot)
            store.Update(r => r with { Vps = r.Vps with { SeenAt = now, SpendCompleteAt = spendIsComplete ? now : r.Vps.SpendCompleteAt, Note = note } });
    }

    static void Stop(Process ssh)
    {
        try
        {
            if (!ssh.HasExited) ssh.Kill();
        }
        catch (Exception error) when (error is InvalidOperationException or System.ComponentModel.Win32Exception)
        {
            Log.Error("vps ssh stop", error);
        }
    }

    internal static string FriendlyNote(string complaint)
    {
        bool Says(params string[] words) => words.Any(w => complaint.Contains(w, StringComparison.OrdinalIgnoreCase));
        return Says("Permission denied") ? "The VPS refused the SSH key"
            : Says("Host key verification failed", "REMOTE HOST IDENTIFICATION") ? "The VPS host key is unknown or has changed"
            : Says("Could not resolve", "timed out", "unreachable", "refused", "No route") ? "The VPS is not reachable, is Tailscale on?"
            : Says("Traceback", "python3") ? "The VPS collector stopped with an error"
            : "The VPS connection closed";
    }
}

static class Backoff
{
    public static readonly TimeSpan Start = TimeSpan.FromSeconds(2);
    static readonly TimeSpan Longest = TimeSpan.FromSeconds(60);

    public static TimeSpan Next(TimeSpan current) => current * 2 < Longest ? current * 2 : Longest;
}
