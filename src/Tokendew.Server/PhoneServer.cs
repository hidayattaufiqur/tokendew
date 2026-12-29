using System.Net;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.Extensions.FileProviders;
using Tokendew.Collectors;
using Tokendew.State;

namespace Tokendew.Server;

static class PhoneServer
{
    public const int MaxReportBytes = 4 * 1024 * 1024, MaxLoadBytes = 4 * 1024;
    const string LoadPath = "/api/laptop/load";
    public const string PagePolicy = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'";
    static readonly TimeSpan AtLeastEvery = TimeSpan.FromSeconds(5), AtMostEvery = TimeSpan.FromSeconds(1);

    public static WebApplication Create(ServerOptions options, ReadingStore store, IReaderLauncher launcher)
    {
        var builder = WebApplication.CreateSlimBuilder(new WebApplicationOptions { ContentRootPath = AppContext.BaseDirectory });
        builder.Logging.SetMinimumLevel(LogLevel.Warning).AddSimpleConsole(o => o.SingleLine = true);
        builder.WebHost.ConfigureKestrel(kestrel =>
        {
            kestrel.Listen(IPAddress.Loopback, options.Port);
            kestrel.AddServerHeader = false;
            kestrel.Limits.MaxRequestBodySize = MaxReportBytes;
        });

        var inbox = new LaptopInbox(store, options.DataFolder);
        builder.Services.AddSingleton<IHostedService>(inbox);
        builder.Services.AddSingleton<IHostedService>(new VpsReader(new(store, launcher, Path.Combine(AppContext.BaseDirectory, "collector", "vps_collector.py"))));

        builder.Services.AddRequestDecompression();
        builder.Services.AddResponseCompression(compression =>
        {
            compression.MimeTypes = ["text/event-stream"];
            compression.Providers.Add<GzipCompressionProvider>();
        });

        var app = builder.Build();
        app.Use(Guard);
        app.UseRequestDecompression();
        app.UseResponseCompression();
        app.UseStaticFiles(new StaticFileOptions
        {
            FileProvider = new PhysicalFileProvider(Path.Combine(AppContext.BaseDirectory, "web")),
            OnPrepareResponse = file => file.Context.Response.Headers.CacheControl = "no-cache",
        });
        app.Run(context => (context.Request.Method, context.Request.Path.Value) switch
        {
            ("GET", "/") => ToPanel(context),
            ("GET", "/api/events") => SendStates(context, store, inbox, app.Lifetime.ApplicationStopping),
            ("POST", "/api/laptop") => Take(context, "report", inbox.Receive),
            ("POST", LoadPath) => Take(context, "load", inbox.ReceiveLoad),
            _ => Answer(context, StatusCodes.Status404NotFound),
        });
        return app;
    }

    static Task Guard(HttpContext context, RequestDelegate next)
    {
        context.Response.Headers.ContentSecurityPolicy = PagePolicy;
        context.Response.Headers.XContentTypeOptions = "nosniff";
        // Set before the body is unpacked, because the unpacking reads the limit once.
        if (context.Request.Path.Value == LoadPath) context.Features.GetRequiredFeature<IHttpMaxRequestBodySizeFeature>().MaxRequestBodySize = MaxLoadBytes;
        return IsOwnHost(context.Request.Host.Host) ? next(context) : Answer(context, StatusCodes.Status403Forbidden);
    }

    static bool IsOwnHost(string host) =>
        host is "127.0.0.1" || host.Equals("localhost", StringComparison.OrdinalIgnoreCase) || host.EndsWith(".ts.net", StringComparison.OrdinalIgnoreCase);

    static Task Answer(HttpContext context, int status)
    {
        context.Response.StatusCode = status;
        return Task.CompletedTask;
    }

    static Task ToPanel(HttpContext context)
    {
        context.Response.Redirect("/panel/index.html");
        return Task.CompletedTask;
    }

    static async Task Take(HttpContext context, string part, Action<ReadOnlySpan<byte>> receive)
    {
        var request = context.Request;
        if (request.Headers["X-Tokendew"] != "laptop")
        {
            await Answer(context, StatusCodes.Status403Forbidden);
            return;
        }
        if (!request.HasJsonContentType())
        {
            await Answer(context, StatusCodes.Status415UnsupportedMediaType);
            return;
        }
        try
        {
            using var body = new MemoryStream();
            await request.Body.CopyToAsync(body, context.RequestAborted);
            receive(body.GetBuffer().AsSpan(0, (int)body.Length));
            context.Response.StatusCode = StatusCodes.Status204NoContent;
        }
        catch (BadHttpRequestException error) { context.Response.StatusCode = error.StatusCode; }
        catch (Exception error) when (error is JsonException or InvalidDataException)
        {
            Log.Error($"A laptop {part} was rejected", error);
            context.Response.StatusCode = StatusCodes.Status400BadRequest;
        }
    }

    static async Task SendStates(HttpContext context, ReadingStore store, LaptopInbox inbox, CancellationToken stopping)
    {
        context.Response.ContentType = "text/event-stream";
        context.Response.Headers.CacheControl = "no-store";
        using var leaving = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted, stopping);
        var changed = new WakeSignal();
        store.Changed += changed.Set;
        try
        {
            while (true)
            {
                var state = StateBuilder.Build(store.Current, inbox.Settings, DateTimeOffset.UtcNow);
                await context.Response.WriteAsync($"data: {StateJson.Serialize(state)}\n\n", Encoding.UTF8, leaving.Token);
                await context.Response.Body.FlushAsync(leaving.Token);
                await Task.Delay(AtMostEvery, leaving.Token);
                await changed.WaitAsync(AtLeastEvery - AtMostEvery, leaving.Token);
            }
        }
        catch (OperationCanceledException) when (leaving.IsCancellationRequested) { }
        finally { store.Changed -= changed.Set; }
    }
}
