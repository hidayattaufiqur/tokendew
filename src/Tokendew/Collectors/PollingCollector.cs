using Tokendew.State;

namespace Tokendew.Collectors;

abstract class PollingCollector(string source, ReadingStore store, TimeSpan interval, string failureNote)
{
    readonly WakeSignal wake = new();
    string? lastError;

    protected ReadingStore Store => store;

    protected abstract void Collect(bool forced);

    public void Wake() => wake.Set();

    public Task Run(CancellationToken stop) => Task.Run(async () =>
    {
        var forced = true;
        while (!stop.IsCancellationRequested)
        {
            CollectSafely(forced);
            try { forced = await wake.WaitAsync(interval, stop); }
            catch (OperationCanceledException) { return; }
        }
    }, CancellationToken.None);

    void CollectSafely(bool forced)
    {
        try
        {
            Collect(forced);
            if (lastError is not null) Log.Info($"{source} works again");
            lastError = null;
            store.Recover(source);
        }
        catch (Exception error)
        {
            if (error.Message != lastError) Log.Error(source, error);
            lastError = error.Message;
            store.Fail(source, failureNote);
        }
    }
}
