using System.IO.Compression;
using System.Net;
using Tokendew.App;
using Tokendew.State;

namespace Tokendew.Tests;

public sealed class PhoneSenderTests : IDisposable
{
    const string Address = "https://pandabox.ts.net:8446";
    static readonly DateTimeOffset Start = DateTimeOffset.Parse("2026-12-28T19:10:00Z");

    readonly ReadingStore store = new();
    readonly FakePhonePage page = new();
    readonly PhoneSender sender;
    Settings settings = new() { PhoneUrl = Address };

    public PhoneSenderTests()
    {
        store.Update(_ => LaptopReportTests.Laptop());
        sender = new(store, () => settings, page);
    }

    sealed class FakePhonePage : HttpMessageHandler
    {
        public List<(HttpRequestMessage Request, string? Type, byte[] Body)> Received { get; } = [];
        public HttpStatusCode Answer { get; set; } = HttpStatusCode.NoContent;

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken stop)
        {
            Received.Add((request, request.Content!.Headers.ContentType!.MediaType, await request.Content.ReadAsByteArrayAsync(stop)));
            return new(Answer);
        }
    }

    Task At(int seconds) => sender.SendIfDue(Start.AddSeconds(seconds));

    [Fact]
    public async Task The_report_goes_out_as_the_contract_says_and_without_titles()
    {
        await At(0);
        var (request, type, body) = Assert.Single(page.Received);
        Assert.Equal((HttpMethod.Post, $"{Address}/api/laptop", "application/json"), (request.Method, request.RequestUri!.ToString(), type));
        Assert.Equal(["laptop"], request.Headers.GetValues("X-Tokendew"));
        Assert.Equal(["gzip"], request.Content!.Headers.ContentEncoding);
        using var report = new MemoryStream();
        using (var gzip = new GZipStream(new MemoryStream(body), CompressionMode.Decompress)) gzip.CopyTo(report);
        Assert.DoesNotContain("Invoice", System.Text.Encoding.UTF8.GetString(report.ToArray()));
        Assert.Equal(3, LaptopReport.Parse(report.ToArray()).T3!.Agents.Count);
    }

    [Fact]
    public async Task Nothing_is_sent_without_an_address()
    {
        settings = new();
        await At(0);
        Assert.Empty(page.Received);
    }

    [Fact]
    public async Task Only_news_of_the_laptop_is_sent_before_the_repeat_is_due()
    {
        await At(0);
        store.Update(r => r with { Vps = r.Vps with { SeenAt = Start } });
        await At(5);
        Assert.Single(page.Received);
        store.Update(r => r with { Gemini = null });
        await At(10);
        settings = settings with { HideTitles = true };
        await At(15);
        Assert.Equal(3, page.Received.Count);
        await At(35);
        Assert.Equal(3, page.Received.Count);
        await At(40);
        Assert.Equal(4, page.Received.Count);
    }

    [Fact]
    public async Task A_page_that_is_away_is_logged_once_and_tried_again_quietly()
    {
        var folder = Directory.CreateTempSubdirectory("tokendew-tests-").FullName;
        var usual = Log.Folder;
        Log.Folder = folder;
        try
        {
            page.Answer = HttpStatusCode.BadGateway;
            await At(0);
            store.Update(r => r with { Gemini = null });
            await At(5);
            Assert.Single(page.Received);
            await At(30);
            await At(60);
            page.Answer = HttpStatusCode.NoContent;
            await At(90);
            Assert.Equal(4, page.Received.Count);
        }
        finally { Log.Folder = usual; }
        var lines = File.ReadAllLines(Path.Combine(folder, "Tokendew.log"));
        Directory.Delete(folder, recursive: true);
        Assert.Collection(lines, line => Assert.Contains("ERROR", line), line => Assert.Contains("reachable again", line));
    }

    public void Dispose() => sender.Dispose();
}
