using Jellyfin.Plugin.GenresSection.Services;
using Jellyfin.Plugin.GenresSection.Web;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Plugins;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;

namespace Jellyfin.Plugin.GenresSection;

/// <summary>
/// Registers the services of the plugin.
/// </summary>
public class PluginServiceRegistrator : IPluginServiceRegistrator
{
    /// <inheritdoc />
    public void RegisterServices(IServiceCollection serviceCollection, IServerApplicationHost applicationHost)
    {
        serviceCollection.AddSingleton<IGenreLibrary, JellyfinGenreLibrary>();
        serviceCollection.AddSingleton(sp => new GenreSectionService(sp.GetRequiredService<IGenreLibrary>()));
        serviceCollection.AddTransient<IStartupFilter, IndexHtmlInjectionStartupFilter>();
        serviceCollection.AddHostedService<StartupService>();
    }
}
