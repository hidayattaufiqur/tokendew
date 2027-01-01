using System.Diagnostics;
using System.IO.Compression;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Tokendew.Collectors;
using Tokendew.Server;
using Tokendew.State;

namespace Tokendew.Tests;

public sealed class PhoneServerTests : IAsyncLifetime
{
    sealed class NoReader : IReaderLauncher
    {
        public Process? Launch(out string problem)
        {
            problem = "No reader here";
            return null;
        }

        public string Explain(string complaint) => complaint;
    }

    readonly string folder = Directory.CreateTempSubdirectory("tokendew-server-").FullName;
    readonly HttpClient http = new(new SocketsHttpHandler { AllowAutoRedirect = false, UseProxy = false, ResponseDrainTimeout = TimeSpan.Zero });
    ReadingStore store = null!;
    WebApplication server = null!;

    public Task InitializeAsync() => StartServer();

    public async Task DisposeAsync()
    {
        http.Dispose();
        await server.StopAsync();
        await server.DisposeAsync();
        Directory.Delete(folder, recursive: true);
    }

    async Task StartServer()
    {
        server = PhoneServer.Create(new(0, folder), store = new(), new NoReader());
        await server.StartAsync();
    }

    string Url(string path) => Assert.Single(server.Urls) + path;

    static byte[] Report(bool hideTitles = true) => LaptopReport.From(LaptopReportTests.Laptop(), 70, hideTitles).ToJson();

    async Task<HttpStatusCode> Post(byte[] body, string? sender = "laptop", string type = "application/json", string path = "/api/laptop", string? encoding = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, Url(path)) { Content = new ByteArrayContent(body) { Headers = { ContentType = new MediaTypeHeaderValue(type) } } };
        if (encoding is not null) request.Content.Headers.ContentEncoding.Add(encoding);
        if (sender is not null) request.Headers.Add("X-Tokendew", sender);
        using var response = await http.SendAsync(request);
        return response.StatusCode;
    }

    static byte[] Packed(byte[] json)
    {
        using var packed = new MemoryStream();
        using (var gzip = new GZipStream(packed, CompressionLevel.Fastest)) gzip.Write(json);
        return packed.ToArray();
    }

    static async Task<JsonElement> NextState(StreamReader events)
    {
        var line = await events.ReadLineAsync().WaitAsync(TimeSpan.FromSeconds(10));
        Assert.Equal("", await events.ReadLineAsync().WaitAsync(TimeSpan.FromSeconds(10)));
        Assert.StartsWith("data: ", line);
        return JsonDocument.Parse(line!["data: ".Length..]).RootElement;
    }

    async Task<string> RawAnswer(string request)
    {
        using var client = new TcpClient();
        var address = new Uri(Url("/"));
        await client.ConnectAsync(IPAddress.Loopback, address.Port);
        await client.GetStream().WriteAsync(Encoding.ASCII.GetBytes($"{request}\r\nHost: localhost\r\nConnection: close\r\n\r\n"));
        return await new StreamReader(client.GetStream()).ReadToEndAsync().WaitAsync(TimeSpan.FromSeconds(10));
    }

    [Fact]
    public async Task It_listens_on_this_machine_only_and_opens_the_panel()
    {
        Assert.StartsWith("http://127.0.0.1:", Url(""));
        using var start = await http.GetAsync(Url("/"));
        Assert.Equal((HttpStatusCode.Redirect, "/panel/index.html"), (start.StatusCode, start.Headers.Location!.ToString()));

        using var page = await http.GetAsync(Url("/panel/index.html"));
        Assert.Equal((HttpStatusCode.OK, "text/html"), (page.StatusCode, page.Content.Headers.ContentType!.MediaType));
        Assert.Equal(PhoneServer.PagePolicy, Assert.Single(page.Headers.GetValues("Content-Security-Policy")));
        Assert.True(page.Headers.CacheControl!.NoCache);
        Assert.NotNull(page.Headers.ETag);
    }

    [Theory]
    [InlineData("localhost", true)]
    [InlineData("127.0.0.1:8790", true)]
    [InlineData("pandabox.tail1234.ts.net:8446", true)]
    [InlineData("example.com", false)]
    [InlineData("pandabox.ts.net.example.com", false)]
    [InlineData("examplets.net", false)]
    [InlineData("192.168.1.4", false)]
    public async Task Only_its_own_names_are_answered(string host, bool isOwn)
    {
        foreach (var path in new[] { "/panel/index.html", "/api/events" })
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, Url(path)) { Headers = { Host = host } };
            using var response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead);
            Assert.Equal(isOwn ? HttpStatusCode.OK : HttpStatusCode.Forbidden, response.StatusCode);
        }
    }

    [Theory]
    [InlineData("GET /nothing HTTP/1.1")]
    [InlineData("GET /panel/ HTTP/1.1")]
    [InlineData("GET /api/laptop HTTP/1.1")]
    [InlineData("OPTIONS /api/laptop HTTP/1.1")]
    [InlineData("GET /collector/vps_collector.py HTTP/1.1")]
    [InlineData("GET /../collector/vps_collector.py HTTP/1.1")]
    [InlineData("GET /panel/../../collector/vps_collector.py HTTP/1.1")]
    [InlineData("GET /%2e%2e/collector/vps_collector.py HTTP/1.1")]
    [InlineData("GET /..%2fcollector/vps_collector.py HTTP/1.1")]
    [InlineData("GET /..%5ccollector%5cvps_collector.py HTTP/1.1")]
    public async Task Everything_else_is_not_found(string request)
    {
        var answer = await RawAnswer(request);
        Assert.StartsWith("HTTP/1.1 404", answer);
        Assert.DoesNotContain("Access-Control", answer);
    }

    [Fact]
    public async Task Only_a_valid_report_of_the_laptop_is_taken()
    {
        Assert.Equal(HttpStatusCode.Forbidden, await Post(Report(), sender: null));
        Assert.Equal(HttpStatusCode.Forbidden, await Post(Report(), sender: "phone"));
        Assert.Equal(HttpStatusCode.UnsupportedMediaType, await Post(Report(), type: "text/plain"));
        Assert.Equal(HttpStatusCode.BadRequest, await Post("{}"u8.ToArray()));
        Assert.Equal(HttpStatusCode.NotFound, await Post(Report(), path: "/api/events"));
        Assert.Equal(HttpStatusCode.NoContent, await Post(Report()));
    }

    [Fact]
    public async Task A_report_may_have_four_megabytes()
    {
        byte[] Padded(int size) => [.. Report(), .. Enumerable.Repeat((byte)' ', size - Report().Length)];
        Assert.Equal(HttpStatusCode.NoContent, await Post(Padded(4 * 1024 * 1024)));
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, await Post(Padded(4 * 1024 * 1024 + 1)));
    }

    [Fact]
    public async Task A_packed_report_is_taken_and_its_limit_counts_the_unpacked_bytes()
    {
        Assert.Equal(HttpStatusCode.NoContent, await Post(Packed(Report()), encoding: "gzip"));
        Assert.Equal(HttpStatusCode.BadRequest, await Post(Report(), encoding: "gzip"));
        byte[] tooLarge = [.. Report(), .. Enumerable.Repeat((byte)' ', 4 * 1024 * 1024)];
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, await Post(Packed(tooLarge), encoding: "gzip"));
    }

    [Fact]
    public async Task A_load_is_taken_with_the_checks_of_a_report_and_shown_although_the_laptop_never_reported()
    {
        const string path = "/api/laptop/load";
        var load = LoadTests.Load(23.4).ToJson();
        Assert.Equal(HttpStatusCode.Forbidden, await Post(load, sender: null, path: path));
        Assert.Equal(HttpStatusCode.UnsupportedMediaType, await Post(load, type: "text/plain", path: path));
        Assert.Equal(HttpStatusCode.BadRequest, await Post("{}"u8.ToArray(), path: path));
        Assert.Empty(store.Current.Loads);
        Assert.StartsWith("HTTP/1.1 404", await RawAnswer("GET /api/laptop/load HTTP/1.1"));

        Assert.Equal(HttpStatusCode.NoContent, await Post(load, path: path));
        using var events = new StreamReader(await http.GetStreamAsync(Url("/api/events")));
        var laptop = (await NextState(events)).GetProperty("hosts").GetProperty("laptop");
        Assert.False(laptop.GetProperty("ok").GetBoolean());
        Assert.Equal(23.4, laptop.GetProperty("load").GetProperty("cpu").GetDouble());
        Assert.InRange(laptop.GetProperty("load").GetProperty("at").GetDateTimeOffset(), DateTimeOffset.UtcNow.AddSeconds(-10), DateTimeOffset.UtcNow);
    }

    [Fact]
    public async Task A_load_may_have_four_kilobytes_also_after_unpacking()
    {
        static byte[] Padded(int size) => [.. LoadTests.Load(1).ToJson(), .. Enumerable.Repeat((byte)' ', size - LoadTests.Load(1).ToJson().Length)];
        Assert.Equal(HttpStatusCode.NoContent, await Post(Padded(4096), path: "/api/laptop/load"));
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, await Post(Padded(4097), path: "/api/laptop/load"));
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, await Post(Packed(Padded(4097)), path: "/api/laptop/load", encoding: "gzip"));
        Assert.Single(store.Current.Loads[Hosts.Laptop]);
    }

    [Fact]
    public async Task The_state_comes_at_once_then_on_change_and_the_stream_ends_with_the_server()
    {
        using var response = await http.GetAsync(Url("/api/events"), HttpCompletionOption.ResponseHeadersRead);
        Assert.Equal("text/event-stream", response.Content.Headers.ContentType!.MediaType);
        Assert.True(response.Headers.CacheControl!.NoStore);
        using var events = new StreamReader(await response.Content.ReadAsStreamAsync());

        var first = await NextState(events);
        Assert.Equal("The laptop has not reported yet", first.GetProperty("hosts").GetProperty("laptop").GetProperty("note").GetString());

        Assert.Equal(HttpStatusCode.NoContent, await Post(Report()));
        var next = await NextState(events);
        while (next.GetProperty("hosts").GetProperty("laptop").GetProperty("seenAt").ValueKind == JsonValueKind.Null) next = await NextState(events);
        Assert.Equal((70, true), (next.GetProperty("settings").GetProperty("notifyAt").GetInt32(), next.GetProperty("settings").GetProperty("hideTitles").GetBoolean()));

        var stopping = Stopwatch.StartNew();
        await server.StopAsync();
        Assert.True(stopping.Elapsed < TimeSpan.FromSeconds(3), $"Stopping took {stopping.Elapsed}");
    }

    [Fact]
    public async Task The_stream_is_packed_and_still_arrives_at_once()
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, Url("/api/events")) { Headers = { AcceptEncoding = { new("gzip") } } };
        using var response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead);
        Assert.Equal(["gzip"], response.Content.Headers.ContentEncoding);
        using var events = new StreamReader(new GZipStream(await response.Content.ReadAsStreamAsync(), CompressionMode.Decompress));
        Assert.Equal("state", (await NextState(events)).GetProperty("type").GetString());
    }

    [Fact]
    public async Task A_page_that_leaves_stops_the_building_of_states_at_once()
    {
        var watching = typeof(ReadingStore).GetField(nameof(ReadingStore.Changed), BindingFlags.Instance | BindingFlags.NonPublic)!;
        using (var events = new StreamReader(await http.GetStreamAsync(Url("/api/events"))))
        {
            await NextState(events);
            Assert.NotNull(watching.GetValue(store));
        }
        for (var deadline = DateTime.UtcNow.AddSeconds(2); watching.GetValue(store) is not null; await Task.Delay(20))
            Assert.True(DateTime.UtcNow < deadline, "Still building states 2 s after the page left");
    }

    [Fact]
    public async Task Titles_reach_the_page_but_never_the_disk_and_the_report_survives_a_restart()
    {
        Assert.Equal(HttpStatusCode.NoContent, await Post(Report(hideTitles: false)));
        using (var live = new StreamReader(await http.GetStreamAsync(Url("/api/events"))))
            Assert.Contains((await NextState(live)).GetProperty("agents").EnumerateArray(), a => a.GetProperty("title").GetString() == LaptopReportTests.SecretTitle);
        await server.StopAsync();
        await server.DisposeAsync();
        Assert.DoesNotContain("Invoice", File.ReadAllText(Assert.Single(Directory.GetFiles(folder))));

        await StartServer();
        using var events = new StreamReader(await http.GetStreamAsync(Url("/api/events")));
        Assert.Equal("2026-12-28T19:08:00.000Z", (await NextState(events)).GetProperty("limits")[0].GetProperty("checkedAt").GetString());
    }

    [Theory]
    [InlineData("", 8790)]
    [InlineData("--port 9000 --data somewhere", 9000)]
    [InlineData("--port 0", null)]
    [InlineData("--port", null)]
    [InlineData("--data", null)]
    [InlineData("--help", null)]
    public void Arguments_are_checked(string arguments, int? port) =>
        Assert.Equal(port, ServerOptions.Parse(arguments.Split(' ', StringSplitOptions.RemoveEmptyEntries))?.Port);
}
