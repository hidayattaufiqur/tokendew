using System.ComponentModel;
using System.Runtime.InteropServices;
using Tokendew.State;

namespace Tokendew.Collectors;

record CpuTimes(long AtMilliseconds, long Idle, long Kernel, long User)
{
    const long LongestGap = 10_000;

    // Windows counts the idle time as kernel time too. A gap longer than some samples is a sleep, not a measurement.
    public double? PercentSince(CpuTimes? before)
    {
        if (before is null || AtMilliseconds - before.AtMilliseconds > LongestGap) return null;
        long idle = Idle - before.Idle, total = Kernel - before.Kernel + User - before.User;
        return idle < 0 || total <= 0 ? null : Math.Round(Math.Max(0, 100.0 * (total - idle) / total), 1);
    }
}

sealed class LaptopLoadCollector(ReadingStore store, Func<CpuTimes> readCpu)
    : PollingCollector(Sources.Load, store, TimeSpan.FromSeconds(2), "The laptop's load could not be read")
{
    const long ShortestGap = 1000;
    static readonly DriveInfo SystemDisk = new(Environment.SystemDirectory);
    CpuTimes? before;

    public LaptopLoadCollector(ReadingStore store) : this(store, ReadCpu) { }

    protected override void Collect(bool forced)
    {
        var times = readCpu();
        if (times.AtMilliseconds - before?.AtMilliseconds < ShortestGap) return;
        var load = new Load(times.PercentSince(before), Environment.ProcessorCount, ReadMemory(), null, ReadDisk(), times.AtMilliseconds / 1000);
        before = times;
        Store.Update(r => r.WithLoad(Hosts.Laptop, load, DateTimeOffset.UtcNow));
    }

    static CpuTimes ReadCpu() =>
        GetSystemTimes(out var idle, out var kernel, out var user) ? new(Environment.TickCount64, idle, kernel, user) : throw new Win32Exception();

    static Space ReadMemory()
    {
        var memory = new MemoryStatus { Length = (uint)Marshal.SizeOf<MemoryStatus>() };
        if (!GlobalMemoryStatusEx(ref memory)) throw new Win32Exception();
        return new((long)(memory.TotalPhysical - memory.AvailablePhysical), (long)memory.TotalPhysical);
    }

    static Space ReadDisk()
    {
        var used = SystemDisk.TotalSize - SystemDisk.TotalFreeSpace;
        return new(used, used + SystemDisk.AvailableFreeSpace);
    }

    [StructLayout(LayoutKind.Sequential)]
    struct MemoryStatus
    {
        public uint Length, PercentUsed;
        public ulong TotalPhysical, AvailablePhysical, TotalPageFile, AvailablePageFile, TotalVirtual, AvailableVirtual, AvailableExtendedVirtual;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetSystemTimes(out long idle, out long kernel, out long user);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GlobalMemoryStatusEx(ref MemoryStatus memory);
}
