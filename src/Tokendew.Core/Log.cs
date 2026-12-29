namespace Tokendew;

static class Log
{
    const long MaxBytes = 1_000_000;
    static readonly Lock Gate = new();

    public static string? Folder { get; set; }

    public static void Info(string message) => Write("INFO ", message);

    public static void Error(string context, Exception error) => Write("ERROR", $"{context}: {error.GetType().Name}: {error.Message}");

    static void Write(string level, string message)
    {
        var line = $"{level} {message.ReplaceLineEndings(" ")}";
        if (Folder is { } folder) Append(folder, $"{DateTimeOffset.Now:yyyy-MM-dd HH:mm:ss.fff zzz} {line}{Environment.NewLine}");
        else Console.WriteLine(line);
    }

    static void Append(string folder, string line)
    {
        string current = Path.Combine(folder, "Tokendew.log"), previous = Path.Combine(folder, "Tokendew.1.log");
        lock (Gate)
        {
            try
            {
                Directory.CreateDirectory(folder);
                if (File.Exists(current) && new FileInfo(current).Length > MaxBytes) File.Move(current, previous, overwrite: true);
                File.AppendAllText(current, line);
            }
            catch (IOException error)
            {
                System.Diagnostics.Trace.WriteLine($"Log file unavailable: {error.Message}");
            }
        }
    }
}
