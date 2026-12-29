using Tokendew.App;
using Tokendew.State;

namespace Tokendew.Collectors;

sealed class CollectorSet : IDisposable
{
    readonly CancellationTokenSource stop = new();
    readonly KillOnCloseJob job = new();
    readonly T3LimitsCollector claude, gemini;
    readonly UsageSummaryCollector usage;
    readonly T3AgentsCollector agents;
    readonly OpenCodeCollector openCode;
    readonly LaptopLoadCollector load;
    readonly VpsCollector vps;
    readonly List<FileSystemWatcher> watchers = [];
    readonly Task running;

    public CollectorSet(ReadingStore store, Func<string> vpsTarget)
    {
        claude = new(Sources.Claude, "claudeAgent.json", store, (r, limits) => r with { Claude = limits });
        gemini = new(Sources.Gemini, "antigravity.json", store, (r, limits) => r with { Gemini = limits });
        usage = new(store);
        agents = new(store);
        openCode = new(store, AppPaths.OpenCodeDatabase);
        load = new(store);
        vps = new(store, new SshLauncher(vpsTarget, job, AppPaths.Ssh), AppPaths.VpsCollector);

        Watch(AppPaths.T3Caches, claude.FileName, claude);
        Watch(AppPaths.T3Caches, gemini.FileName, gemini);
        Watch(AppPaths.T3UserData, UsageSummaryCollector.FileName, usage);
        running = Task.WhenAll(claude.Run(stop.Token), gemini.Run(stop.Token), usage.Run(stop.Token), agents.Run(stop.Token), openCode.Run(stop.Token), load.Run(stop.Token), vps.Run(stop.Token));
    }

    void Watch(string folder, string file, PollingCollector collector)
    {
        if (!Directory.Exists(folder))
        {
            Log.Info($"No folder to watch for {file}, polling only");
            return;
        }
        var watcher = new FileSystemWatcher(folder, file) { NotifyFilter = NotifyFilters.LastWrite | NotifyFilters.FileName | NotifyFilters.Size };
        watcher.Changed += (_, _) => collector.Wake();
        watcher.Created += (_, _) => collector.Wake();
        watcher.Renamed += (_, _) => collector.Wake();
        watcher.EnableRaisingEvents = true;
        watchers.Add(watcher);
    }

    public void Refresh()
    {
        foreach (var collector in new PollingCollector[] { claude, gemini, usage, agents, openCode, load }) collector.Wake();
        vps.Wake();
    }

    public void ReconnectVps() => vps.Reconnect();

    public void Dispose()
    {
        foreach (var watcher in watchers) watcher.Dispose();
        stop.Cancel();
        WaitFor(running, TimeSpan.FromSeconds(4));
        job.Dispose();
    }

    internal static void WaitFor(Task running, TimeSpan atMost)
    {
        try
        {
            if (!running.Wait(atMost)) Log.Info("Collectors did not stop in time");
        }
        catch (AggregateException error) { Log.Error("collectors", error.GetBaseException()); }
    }
}
