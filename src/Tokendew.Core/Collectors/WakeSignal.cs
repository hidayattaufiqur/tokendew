namespace Tokendew.Collectors;

sealed class WakeSignal
{
    readonly SemaphoreSlim signal = new(0, 1);

    public void Set()
    {
        lock (signal)
            if (signal.CurrentCount == 0) signal.Release();
    }

    public Task<bool> WaitAsync(TimeSpan atMost, CancellationToken stop) => signal.WaitAsync(atMost, stop);
}
