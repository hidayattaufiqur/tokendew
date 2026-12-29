using Tokendew.State;

namespace Tokendew.Server;

static class Program
{
    static async Task<int> Main(string[] arguments)
    {
        if (ServerOptions.Parse(arguments) is not { } options)
        {
            Console.Error.WriteLine(ServerOptions.Usage);
            return 2;
        }
        await using var server = PhoneServer.Create(options, new ReadingStore(), new LocalLauncher());
        await server.StartAsync();
        Log.Info($"Listening on {string.Join(", ", server.Urls)}, data in {options.DataFolder}");
        await server.WaitForShutdownAsync();
        Log.Info("Stopped");
        return 0;
    }
}
