using System.Text.Json;
using Tokendew.State;

namespace Tokendew.Server;

sealed class LaptopInbox : BackgroundService
{
    static readonly TimeSpan SaveEvery = TimeSpan.FromMinutes(1);

    record Delivery(DateTimeOffset ReceivedAt, LaptopReport Report);

    readonly ReadingStore store;
    readonly string path;
    volatile Delivery? latest;
    Delivery? saved;

    public LaptopInbox(ReadingStore store, string folder)
    {
        this.store = store;
        path = Path.Combine(folder, "laptop-report.json");
        store.Update(r => r with { LaptopLink = new(null) });
        Restore();
    }

    public VisibleSettings Settings => new($"{Environment.UserName}@{Environment.MachineName}", latest?.Report.HideTitles ?? false, false, latest?.Report.NotifyAt ?? 80, false);

    public void Receive(ReadOnlySpan<byte> json) => Take(new(DateTimeOffset.UtcNow, LaptopReport.Parse(json)));

    public void ReceiveLoad(ReadOnlySpan<byte> json)
    {
        var load = Load.Parse(json);
        store.Update(r => r.WithLoad(Hosts.Laptop, load, DateTimeOffset.UtcNow));
    }

    void Take(Delivery delivery)
    {
        latest = delivery;
        FarmCalendar.Zone = TimeZoneInfo.FindSystemTimeZoneById(delivery.Report.TimeZone);
        store.Update(r => delivery.Report.ApplyTo(r, delivery.ReceivedAt));
    }

    void Restore()
    {
        if (!File.Exists(path)) return;
        try
        {
            var delivery = JsonSerializer.Deserialize<Delivery>(File.ReadAllBytes(path), LaptopReport.Json) ?? throw new JsonException("The file is empty");
            Take(saved = delivery with { Report = delivery.Report.Checked() });
        }
        catch (Exception error) when (error is JsonException or IOException or UnauthorizedAccessException) { Log.Error("The last laptop report is not usable, waiting for a new one", error); }
    }

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        using var timer = new PeriodicTimer(SaveEvery);
        try
        {
            while (await timer.WaitForNextTickAsync(stop)) Save();
        }
        catch (OperationCanceledException) { Save(); }
    }

    void Save()
    {
        if (latest is not { } delivery || delivery == saved) return;
        try
        {
            AtomicFile.Write(path, JsonSerializer.Serialize(delivery with { Report = delivery.Report.WithoutTitles() }, LaptopReport.Json));
            saved = delivery;
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException) { Log.Error("The laptop report was not saved", error); }
    }
}
