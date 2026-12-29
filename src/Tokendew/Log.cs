namespace Tokendew;

static class Log
{
    const long MaxBytes = 1_000_000;
    static readonly Lock Gate = new();

    public static string Folder { get; set; } = AppPaths.Logs;

    static string Current => Path.Combine(Folder, "Tokendew.log");
    static string Previous => Path.Combine(Folder, "Tokendew.1.log");

    public static void Info(string message) => Write("INFO ", message);

    public static void Error(string context, Exception error) => Write("ERROR", $"{context}: {error.GetType().Name}: {error.Message}");

    static void Write(string level, string message)
    {
        lock (Gate)
        {
            try
            {
                Directory.CreateDirectory(Folder);
                if (File.Exists(Current) && new FileInfo(Current).Length > MaxBytes) File.Move(Current, Previous, overwrite: true);
                File.AppendAllText(Current, $"{DateTimeOffset.Now:yyyy-MM-dd HH:mm:ss.fff zzz} {level} {message.ReplaceLineEndings(" ")}{Environment.NewLine}");
            }
            catch (IOException error)
            {
                System.Diagnostics.Trace.WriteLine($"Log file unavailable: {error.Message}");
            }
        }
    }
}
