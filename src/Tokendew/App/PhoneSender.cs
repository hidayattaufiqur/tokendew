using System.IO.Compression;
using System.Net.Http.Headers;
using System.Net.Mime;
using Tokendew.State;

namespace Tokendew.App;

sealed class PhoneSender : IDisposable
{
    static readonly TimeSpan CheckEvery = TimeSpan.FromSeconds(5), Timeout = TimeSpan.FromSeconds(15);
    static readonly TimeSpan LoadEvery = TimeSpan.FromSeconds(2), LoadTimeout = TimeSpan.FromSeconds(5);
    // One check earlier than the 30 s of the contract, so a late timer still keeps it.
    static readonly TimeSpan RepeatAfter = TimeSpan.FromSeconds(24);

    record Outgoing(string Address, int NotifyAt, bool HideTitles, Readings LaptopReadings);

    readonly ReadingStore store;
    readonly Func<Settings> settings;
    readonly HttpClient http;
    readonly CancellationTokenSource stop = new();
    Outgoing? last;
    DateTimeOffset lastTryAt;
    bool isFailing;
    LoadSample? lastLoad;
    bool isLoadFailing;

    public PhoneSender(ReadingStore store, Func<Settings> settings) : this(store, settings, new SocketsHttpHandler { AllowAutoRedirect = false, UseCookies = false, UseProxy = false }) =>
        _ = Task.WhenAll(Task.Run(() => Repeat(CheckEvery, SendIfDue)), Task.Run(() => Repeat(LoadEvery, SendLoadIfNew)));

    internal PhoneSender(ReadingStore store, Func<Settings> settings, HttpMessageHandler handler)
    {
        this.store = store;
        this.settings = settings;
        http = new(handler) { Timeout = Timeout };
    }

    async Task Repeat(TimeSpan interval, Func<DateTimeOffset, Task> send)
    {
        using var timer = new PeriodicTimer(interval);
        try
        {
            while (await timer.WaitForNextTickAsync(stop.Token)) await send(DateTimeOffset.UtcNow);
        }
        catch (OperationCanceledException) when (stop.IsCancellationRequested) { }
    }

    internal async Task SendIfDue(DateTimeOffset now)
    {
        var current = settings();
        if (current.PhoneUrl == "")
        {
            (last, isFailing) = (null, false);
            return;
        }
        var readings = store.Current;
        var next = new Outgoing(current.PhoneUrl, current.NotifyAt, current.HideTitles, readings with { Vps = VpsReading.Connecting, Loads = readings.Loads.Clear() });
        var hasNews = isFailing ? next.Address != last?.Address : next != last;
        if (!hasNews && now - lastTryAt < RepeatAfter) return;

        (last, lastTryAt) = (next, now);
        try
        {
            await Post($"{next.Address}/api/laptop", Packed(LaptopReport.From(next.LaptopReadings, next.NotifyAt, next.HideTitles).ToJson()), "gzip", stop.Token);
            if (isFailing) Log.Info("The phone page is reachable again");
            isFailing = false;
        }
        catch (Exception error) when (!stop.IsCancellationRequested)
        {
            if (!isFailing) Log.Error("The phone page does not take the laptop's report, trying again quietly", error);
            isFailing = true;
        }
    }

    internal async Task SendLoadIfNew(DateTimeOffset now)
    {
        var address = settings().PhoneUrl;
        if (address == "")
        {
            isLoadFailing = false;
            return;
        }
        // The server stamps the time, so an old sample, for example from before a sleep, would look new there.
        if (store.Current.Loads.GetValueOrDefault(Hosts.Laptop) is not [.., var newest] || newest == lastLoad || now - newest.At > LoadTimeout) return;

        lastLoad = newest;
        using var giveUp = CancellationTokenSource.CreateLinkedTokenSource(stop.Token);
        giveUp.CancelAfter(LoadTimeout);
        try
        {
            await Post($"{address}/api/laptop/load", newest.Load.ToJson(), null, giveUp.Token);
            if (isLoadFailing) Log.Info("The phone page takes the laptop's load again");
            isLoadFailing = false;
        }
        catch (Exception error) when (!stop.IsCancellationRequested)
        {
            if (!isLoadFailing) Log.Error("The phone page does not take the laptop's load, trying again quietly", error);
            isLoadFailing = true;
        }
    }

    async Task Post(string address, byte[] json, string? encoding, CancellationToken giveUp)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, address)
        {
            Content = new ByteArrayContent(json) { Headers = { ContentType = new MediaTypeHeaderValue(MediaTypeNames.Application.Json) } },
        };
        if (encoding is not null) request.Content.Headers.ContentEncoding.Add(encoding);
        request.Headers.Add("X-Tokendew", "laptop");
        using var response = await http.SendAsync(request, giveUp);
        response.EnsureSuccessStatusCode();
    }

    static byte[] Packed(byte[] json)
    {
        using var packed = new MemoryStream();
        using (var gzip = new GZipStream(packed, CompressionLevel.Fastest)) gzip.Write(json);
        return packed.ToArray();
    }

    public void Dispose()
    {
        stop.Cancel();
        http.Dispose();
    }
}
