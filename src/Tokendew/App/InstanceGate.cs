namespace Tokendew.App;

sealed class InstanceGate : IDisposable
{
    public const string ShowPanel = "panel", ShowFarm = "farm", Quit = "quit";
    static readonly string[] Requests = [ShowPanel, ShowFarm, Quit];

    readonly Mutex mutex;
    readonly Dictionary<string, EventWaitHandle> signals;
    readonly List<RegisteredWaitHandle> waits = [];

    public InstanceGate()
    {
        mutex = new Mutex(true, @"Local\Tokendew.Instance", out var isFirst);
        IsFirst = isFirst;
        signals = Requests.ToDictionary(r => r, r => new EventWaitHandle(false, EventResetMode.AutoReset, $@"Local\Tokendew.{r}"));
    }

    public bool IsFirst { get; }

    public void Send(string request) => signals[request].Set();

    public void Listen(Action<string> obey)
    {
        foreach (var (request, signal) in signals)
            waits.Add(ThreadPool.RegisterWaitForSingleObject(signal, (_, _) => obey(request), null, Timeout.Infinite, executeOnlyOnce: false));
    }

    public void Dispose()
    {
        foreach (var wait in waits) wait.Unregister(null);
        foreach (var signal in signals.Values) signal.Dispose();
        mutex.Dispose();
    }
}
