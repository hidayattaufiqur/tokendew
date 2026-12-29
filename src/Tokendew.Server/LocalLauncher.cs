using System.ComponentModel;
using System.Diagnostics;
using Tokendew.Collectors;

namespace Tokendew.Server;

// The script writes at least every 10 s and ends when nobody reads, so it also ends when this server is killed.
sealed class LocalLauncher : IReaderLauncher
{
    public Process? Launch(out string problem)
    {
        problem = "";
        try { return Process.Start(VpsCollector.ReaderCommand("python3", "-u", "-")); }
        catch (Win32Exception error)
        {
            Log.Error("python3", error);
            problem = "python3 could not be started on the VPS";
            return null;
        }
    }

    public string Explain(string complaint) => complaint.Length > 0 ? "The VPS collector stopped with an error" : "The VPS collector stopped";
}
