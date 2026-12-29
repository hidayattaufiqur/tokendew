namespace Tokendew.Server;

record ServerOptions(int Port, string DataFolder)
{
    public const string Usage = "Usage: tokendew-server [--port 8790] [--data <folder>]";

    public static ServerOptions? Parse(string[] arguments)
    {
        var options = new ServerOptions(8790, Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "tokendew-server"));
        for (var i = 0; i < arguments.Length; i += 2)
        {
            var value = i + 1 < arguments.Length ? arguments[i + 1] : "";
            if (arguments[i] == "--port" && ushort.TryParse(value, out var port) && port > 0) options = options with { Port = port };
            else if (arguments[i] == "--data" && value != "") options = options with { DataFolder = Path.GetFullPath(value) };
            else return null;
        }
        return options;
    }
}
