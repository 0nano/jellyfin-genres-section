using System;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.GenresSection.Web;

/// <summary>
/// Registers the script in File Transformation when the server starts (if that plugin is installed).
/// </summary>
public sealed class StartupService : IHostedService
{
    private readonly ILogger<StartupService> _logger;

    /// <summary>
    /// Initializes a new instance of the <see cref="StartupService"/> class.
    /// </summary>
    /// <param name="logger">The logger.</param>
    public StartupService(ILogger<StartupService> logger)
    {
        _logger = logger;
    }

    /// <inheritdoc />
    public Task StartAsync(CancellationToken cancellationToken)
    {
        // Run in the background: File Transformation may need a few seconds before accepting registrations.
        _ = Task.Run(() => RegisterAsync(cancellationToken), CancellationToken.None);
        return Task.CompletedTask;
    }

    /// <inheritdoc />
    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;

    private async Task RegisterAsync(CancellationToken cancellationToken)
    {
        for (var attempt = 0; attempt < 6 && !cancellationToken.IsCancellationRequested; attempt++)
        {
            if (FileTransformationIntegration.FindAssembly() is null)
            {
                FileTransformationIntegration.TryRegister(_logger);
                return;
            }

            if (FileTransformationIntegration.TryRegister(_logger))
            {
                return;
            }

            await Task.Delay(TimeSpan.FromSeconds(5), cancellationToken).ConfigureAwait(false);
        }
    }
}
