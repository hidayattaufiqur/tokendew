using System.Diagnostics;
using Tokendew.App;

namespace Tokendew.Collectors;

sealed class SshLauncher(Func<string> target, KillOnCloseJob job, string sshPath) : IReaderLauncher
{
    public Process? Launch(out string problem)
    {
        var host = target();
        problem = !Settings.IsValidVpsTarget(host) ? "No VPS is set up"
            : !File.Exists(sshPath) ? "Windows OpenSSH is not installed"
            : "";
        if (problem.Length > 0) return null;

        var ssh = Process.Start(VpsCollector.ReaderCommand(sshPath, "-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10",
            "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=3", host, "python3", "-u", "-"))!;
        job.Add(ssh);
        return ssh;
    }

    public string Explain(string complaint)
    {
        bool Says(params string[] words) => words.Any(w => complaint.Contains(w, StringComparison.OrdinalIgnoreCase));
        return Says("Permission denied") ? "The VPS refused the SSH key"
            : Says("Host key verification failed", "REMOTE HOST IDENTIFICATION") ? "The VPS host key is unknown or has changed"
            : Says("Could not resolve", "timed out", "unreachable", "refused", "No route") ? "The VPS is not reachable, is Tailscale on?"
            : Says("Traceback", "python3") ? "The VPS collector stopped with an error"
            : "The VPS connection closed";
    }
}
