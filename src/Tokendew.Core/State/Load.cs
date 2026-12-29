using System.Text.Json;

namespace Tokendew.State;

record Space(long Used, long Total);

record Load(double? Cpu, int Cores, Space Memory, Space? Swap, Space Disk, long UptimeSeconds)
{
    public static Load Parse(ReadOnlySpan<byte> json) =>
        (JsonSerializer.Deserialize<Load>(json, LaptopReport.Json) ?? throw new JsonException("The load is empty")).Checked();

    public byte[] ToJson() => JsonSerializer.SerializeToUtf8Bytes(this, LaptopReport.Json);

    public Load Checked() =>
        Cpu is null or (>= 0 and <= 100) && Cores >= 1 && IsValid(Memory) && (Swap is null || IsValid(Swap)) && IsValid(Disk) && UptimeSeconds >= 0
            ? this : throw new JsonException("The load has a number out of range");

    static bool IsValid(Space space) => space.Used >= 0 && space.Total > 0 && space.Used <= space.Total;
}

record LoadSample(DateTimeOffset At, Load Load)
{
    public static readonly TimeSpan KeptFor = TimeSpan.FromMinutes(10);
}
