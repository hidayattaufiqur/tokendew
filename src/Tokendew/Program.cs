using System.Runtime.InteropServices;
using Tokendew.App;

namespace Tokendew;

static class Program
{
    const uint AnyProcess = uint.MaxValue;

    [STAThread]
    static int Main(string[] arguments)
    {
        Log.Folder = AppPaths.Logs;
        AppDomain.CurrentDomain.UnhandledException += (_, e) => Log.Error("crash", e.ExceptionObject as Exception ?? new InvalidOperationException("unknown"));
        SQLitePCL.Batteries_V2.Init();

        if (ValueOf(arguments, "--dump") is { } dump)
        {
            StateDump.Write(dump);
            return 0;
        }

        ApplicationConfiguration.Initialize();
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.ThreadException += (_, e) => Log.Error("window", e.Exception);

        using var gate = new InstanceGate();
        var show = ValueOf(arguments, "--show");
        var quit = arguments.Contains("--quit");
        if (!gate.IsFirst)
        {
            AllowSetForegroundWindow(AnyProcess);
            gate.Send(quit ? InstanceGate.Quit : show == InstanceGate.ShowFarm ? InstanceGate.ShowFarm : InstanceGate.ShowPanel);
            return 0;
        }
        if (quit) return 0;

        Log.Info($"Tokendew {Application.ProductVersion} started");
        using var app = new TrayApp(show, gate);
        Application.Run(app);
        return 0;
    }

    static string? ValueOf(string[] arguments, string name) =>
        Array.IndexOf(arguments, name) is var at and >= 0 && at + 1 < arguments.Length ? arguments[at + 1] : null;

    [DllImport("user32.dll")]
    static extern bool AllowSetForegroundWindow(uint process);
}
