using System.Diagnostics;
using System.Text;
using Tokendew.State;

namespace Tokendew.Collectors;

interface IReaderLauncher
{
    Process? Launch(out string problem);
    string Explain(string complaint);
}

sealed class VpsCollector(ReadingStore store, IReaderLauncher launcher, string scriptPath)
{
    static readonly TimeSpan Silence = TimeSpan.FromSeconds(45), History = TimeSpan.FromDays(35);
    static readonly string[] SourcesWithoutSpend = ["kanban", "quota", "load"];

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
        if (!File.Exists(scriptPath)) return "The VPS collector script is missing";

        using var current = connection = CancellationTokenSource.CreateLinkedTokenSource(stop);
        try
        {
            using var reader = launcher.Launch(out var problem);
            return reader is null ? problem : await Listen(reader, current.Token);
        }
        finally { connection = null; }
    }

    async Task<string> Listen(Process reader, CancellationToken stop)
    {
        var errors = reader.StandardError.ReadToEndAsync(CancellationToken.None);
        try
        {
            await SendScript(reader.StandardInput, stop);
            await ReadLines(reader.StandardOutput, stop);
        }
        catch (OperationCanceledException) when (stop.IsCancellationRequested) { return "Reconnecting to the VPS"; }
        catch (TimeoutException) { return "The VPS went quiet"; }
        catch (IOException error) { Log.Error("vps", error); }
        finally { Stop(reader); }
        var complaint = await errors;
        if (complaint.Length > 0) Log.Info($"vps said: {complaint[..Math.Min(300, complaint.Length)]}");
        return launcher.Explain(complaint);
    }

    public static ProcessStartInfo ReaderCommand(string program, params IEnumerable<string> arguments) => new(program, arguments)
    {
        UseShellExecute = false, CreateNoWindow = true,
        RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
        StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8,
    };

    async Task SendScript(StreamWriter input, CancellationToken stop)
    {
        var script = (await File.ReadAllTextAsync(scriptPath, stop)).ReplaceLineEndings("\n");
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
            received.RemoveAll(r => r.At < now - History);
            // A connection that opens without one of the spend sources lacks rows that the connection before it had.
            if (spendIsComplete) earlier = [];
            CommandCodeRequest[] requests = earlier.Count == 0 ? [.. received] : [.. earlier.Union(received)];
            store.Update(r => WithLoad(r) with
            {
                Vps = new(true, note, now, spendIsComplete ? now : r.Vps.SpendCompleteAt, snapshot.Agents, snapshot.Quota ?? r.Vps.Quota, requests) { Crew = snapshot.Crew },
            });
        }
        else if (receivedSnapshot)
            store.Update(r => WithLoad(r) with { Vps = r.Vps with { SeenAt = now, SpendCompleteAt = spendIsComplete ? now : r.Vps.SpendCompleteAt, Note = note } });

        Readings WithLoad(Readings readings) => line.Load is { } load ? readings.WithLoad(Hosts.Vps, load, now) : readings;
    }

    static void Stop(Process reader)
    {
        try
        {
            if (!reader.HasExited) reader.Kill();
        }
        catch (Exception error) when (error is InvalidOperationException or System.ComponentModel.Win32Exception)
        {
            Log.Error("vps stop", error);
        }
    }
}

static class Backoff
{
    public static readonly TimeSpan Start = TimeSpan.FromSeconds(2);
    static readonly TimeSpan Longest = TimeSpan.FromSeconds(60);

    public static TimeSpan Next(TimeSpan current) => current * 2 < Longest ? current * 2 : Longest;
}
