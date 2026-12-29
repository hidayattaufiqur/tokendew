using System.Runtime.CompilerServices;
using Tokendew.State;

[assembly: CollectionBehavior(DisableTestParallelization = true)]

namespace Tokendew.Tests;

static class TestSetup
{
    [ModuleInitializer]
    internal static void Run()
    {
        FarmCalendar.Zone = TimeZoneInfo.FindSystemTimeZoneById("Asia/Jakarta");
        Log.Folder = Path.Combine(Path.GetTempPath(), "tokendew-tests-log");
        SQLitePCL.Batteries_V2.Init();
    }
}
