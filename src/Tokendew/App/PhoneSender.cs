using System.IO.Compression;
using System.Net.Http.Headers;
using System.Net.Mime;
using Tokendew.State;

namespace Tokendew.App;

sealed class PhoneSender : IDisposable
{
    static readonly TimeSpan CheckEvery = TimeSpan.FromSeconds(5), Timeout = TimeSpan.FromSeconds(15);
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

    public PhoneSender(ReadingStore store, Func<Settings> settings) : this(store, settings, new SocketsHttpHandler { AllowAutoRedirect = false, UseCookies = false, UseProxy = false }) =>
        _ = Task.Run(Run);

    internal PhoneSender(ReadingStore store, Func<Settings> settings, HttpMessageHandler handler)
    {
        this.store = store;
        this.settings = settings;
        http = new(handler) { Timeout = Timeout };
    }

    async Task Run()
    {
        using var timer = new PeriodicTimer(CheckEvery);
        try
        {
            while (await timer.WaitForNextTickAsync(stop.Token)) await SendIfDue(DateTimeOffset.UtcNow);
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
        var next = new Outgoing(current.PhoneUrl, current.NotifyAt, current.HideTitles, store.Current with { Vps = VpsReading.Connecting });
        var hasNews = isFailing ? next.Address != last?.Address : next != last;
        if (!hasNews && now - lastTryAt < RepeatAfter) return;

        (last, lastTryAt) = (next, now);
        try
        {
            await Send(next);
            if (isFailing) Log.Info("The phone page is reachable again");
            isFailing = false;
        }
        catch (Exception error) when (!stop.IsCancellationRequested)
        {
            if (!isFailing) Log.Error("The phone page does not take the laptop's report, trying again quietly", error);
            isFailing = true;
        }
    }

    async Task Send(Outgoing outgoing)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, $"{outgoing.Address}/api/laptop")
        {
            Content = new ByteArrayContent(Packed(LaptopReport.From(outgoing.LaptopReadings, outgoing.NotifyAt, outgoing.HideTitles).ToJson()))
            {
                Headers = { ContentType = new MediaTypeHeaderValue(MediaTypeNames.Application.Json), ContentEncoding = { "gzip" } },
            },
        };
        request.Headers.Add("X-Tokendew", "laptop");
        using var response = await http.SendAsync(request, stop.Token);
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
