using Tokendew.Collectors;
using Tokendew.State;

namespace Tokendew.App;

sealed class StatePump
{
    static readonly TimeSpan AtLeastEvery = TimeSpan.FromSeconds(5), AtMostEvery = TimeSpan.FromMilliseconds(250);

    readonly WakeSignal changed = new(), refreshAsked = new();
    readonly CancellationTokenSource stop = new();

    public StatePump(ReadingStore store, Func<VisibleSettings> settings, Func<bool> isWatched, Action<FarmState, string> publish)
    {
        store.Changed += changed.Set;
        _ = Task.Run(async () =>
        {
            while (!stop.IsCancellationRequested)
            {
                try
                {
                    var state = StateBuilder.Build(store.Current, settings(), DateTimeOffset.UtcNow);
                    publish(state, StateJson.Serialize(state));
                    await Task.Delay(AtMostEvery, stop.Token);
                    await (isWatched() ? changed : refreshAsked).WaitAsync(AtLeastEvery - AtMostEvery, stop.Token);
                }
                catch (OperationCanceledException) { return; }
                catch (Exception error)
                {
                    Log.Error("state", error);
                    await Task.Delay(AtLeastEvery);
                }
            }
        });
    }

    public void PublishNow()
    {
        changed.Set();
        refreshAsked.Set();
    }

    public void Stop() => stop.Cancel();
}
