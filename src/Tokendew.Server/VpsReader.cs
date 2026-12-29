using Tokendew.Collectors;

namespace Tokendew.Server;

sealed class VpsReader(VpsCollector collector) : BackgroundService
{
    protected override Task ExecuteAsync(CancellationToken stop) => collector.Run(stop);
}
