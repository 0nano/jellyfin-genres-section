using System.Security.Claims;
using System.Text.RegularExpressions;
using Jellyfin.Plugin.GenresSection.Api;
using Jellyfin.Plugin.GenresSection.Services;
using Jellyfin.Plugin.GenresSection.Web;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Plugins;
using MediaBrowser.Model.Serialization;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Moq;
using Xunit;

namespace Jellyfin.Plugin.GenresSection.Tests;

public class PluginTests
{
    private static Plugin CreatePlugin()
    {
        var paths = new Mock<IApplicationPaths>();
        var dir = Path.Combine(Path.GetTempPath(), "gs-plugin-" + Guid.NewGuid().ToString("N"));
        paths.SetupGet(p => p.PluginConfigurationsPath).Returns(dir);
        paths.SetupGet(p => p.PluginsPath).Returns(dir);
        return new Plugin(paths.Object, new Mock<IXmlSerializer>().Object);
    }

    [Fact]
    public void Plugin_IdMatchesTheManifestAndTheConfigPage()
    {
        var plugin = CreatePlugin();
        var manifest = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "build.yaml"));
        var guid = Regex.Match(manifest, "guid: \"([^\"]+)\"").Groups[1].Value;

        Assert.Equal(Guid.Parse(guid), plugin.Id);
        Assert.Equal(Plugin.PluginId, guid);
        Assert.Same(plugin, Plugin.Instance);

        var page = Assert.Single(plugin.GetPages());
        using var stream = typeof(Plugin).Assembly.GetManifestResourceStream(page.EmbeddedResourcePath);
        Assert.NotNull(stream);
        var html = new StreamReader(stream!).ReadToEnd();
        Assert.Contains("pluginUniqueId: '" + Plugin.PluginId + "'", html, StringComparison.Ordinal);
    }

    [Fact]
    public void ConfigPage_ReadsAndWritesEveryConfigurationProperty()
    {
        using var stream = typeof(Plugin).Assembly.GetManifestResourceStream("Jellyfin.Plugin.GenresSection.Configuration.configPage.html")!;
        var html = new StreamReader(stream).ReadToEnd();

        foreach (var property in typeof(Configuration.PluginConfiguration).GetProperties().Where(p => p.DeclaringType == typeof(Configuration.PluginConfiguration)))
        {
            // Written on submit...
            Assert.Contains("config." + property.Name + " = ", html, StringComparison.Ordinal);

            // ... and read on pageshow.
            Assert.Matches(@"(=|\()\s*config\." + property.Name + @"\b", html);
        }
    }

    [Fact]
    public void ServiceRegistrator_RegistersEverything()
    {
        var services = new ServiceCollection();
        new PluginServiceRegistrator().RegisterServices(services, new Mock<IServerApplicationHost>().Object);

        Assert.Contains(services, s => s.ServiceType == typeof(IGenreLibrary) && s.ImplementationType == typeof(JellyfinGenreLibrary));
        Assert.Contains(services, s => s.ServiceType == typeof(GenreSectionService));
        Assert.Contains(services, s => s.ServiceType == typeof(IStartupFilter) && s.ImplementationType == typeof(IndexHtmlInjectionStartupFilter));
        Assert.Contains(services, s => s.ServiceType == typeof(IHostedService) && s.ImplementationType == typeof(StartupService));

        services.AddSingleton<IGenreLibrary>(new FakeGenreLibrary());
        using var provider = services.BuildServiceProvider();
        Assert.NotNull(provider.GetRequiredService<GenreSectionService>());
    }

    [Theory]
    [InlineData("genres-section.js")]
    [InlineData("genres-section.css")]
    [InlineData("genre-view.js")]
    public void WebResources_AreEmbedded(string name)
    {
        Assert.False(string.IsNullOrWhiteSpace(GenresSectionController.ReadResource(name)));
    }

    [Fact]
    public void Controller_ServesTheClientFiles()
    {
        var controller = new GenresSectionController(new GenreSectionService(new FakeGenreLibrary()))
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
        };

        var script = Assert.IsType<ContentResult>(controller.GetClientScript());
        Assert.StartsWith("application/javascript", script.ContentType, StringComparison.Ordinal);
        Assert.Contains("GenresSectionPlugin", script.Content, StringComparison.Ordinal);
        Assert.Contains("GenresSectionGenreView", script.Content, StringComparison.Ordinal);
        Assert.True(
            script.Content!.IndexOf("GenresSectionPlugin", StringComparison.Ordinal) < script.Content.IndexOf("GenresSectionGenreView", StringComparison.Ordinal),
            "The home section script comes first.");

        var style = Assert.IsType<ContentResult>(controller.GetClientStyle());
        Assert.StartsWith("text/css", style.ContentType, StringComparison.Ordinal);
        Assert.Contains(".genresSectionPlugin", style.Content, StringComparison.Ordinal);
        // The genre page has no style of its own: only the classes of the web client.
        Assert.DoesNotContain(".genresSectionView", style.Content, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("horreur", "../web/#/genressection?genre=horreur")]
    [InlineData("science fiction&x", "../web/#/genressection?genre=science%20fiction%26x")]
    [InlineData(null, "../web/#/genressection?genre=")]
    public void Controller_RedirectsTheGenrePageOfPreviousVersionsToTheWebClient(string? id, string expected)
    {
        var controller = new GenresSectionController(new GenreSectionService(new FakeGenreLibrary()))
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
        };

        var redirect = Assert.IsType<RedirectResult>(controller.GetGenrePage(id));
        Assert.Equal(expected, redirect.Url);
        Assert.False(redirect.Permanent);
    }

    [Fact]
    public void ReadResources_IsNullWhenAResourceIsMissing()
    {
        Assert.Null(GenresSectionController.ReadResources(["genres-section.js", "missing.js"]));
    }

    [Fact]
    public void Controller_UsesTheAuthenticatedUser()
    {
        var library = new FakeGenreLibrary();
        var user = Guid.NewGuid();
        library.Users.Add(user);
        library.Add("Alien", Jellyfin.Data.Enums.BaseItemKind.Movie, "Horror");
        var controller = new GenresSectionController(new GenreSectionService(library, () => new Configuration.PluginConfiguration(), TimeProvider.System))
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(new ClaimsIdentity([new Claim("Jellyfin-UserId", user.ToString())], "Test"))
                }
            }
        };

        var section = controller.GetSection().Value!;
        Assert.Equal("horreur", Assert.Single(section.Genres).Id);

        var items = controller.GetGenreItems("horreur").Value!;
        Assert.Equal("Alien", Assert.Single(items.Movies).Name);
        Assert.Empty(items.Series);

        Assert.IsType<NotFoundResult>(controller.GetGenreItems("nope").Result);
    }

    [Fact]
    public void Controller_WithoutUserIsUnauthorized()
    {
        var controller = new GenresSectionController(new GenreSectionService(new FakeGenreLibrary()))
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
        };

        Assert.IsType<UnauthorizedResult>(controller.GetSection().Result);
        Assert.IsType<UnauthorizedResult>(controller.GetGenreItems("action").Result);
        Assert.Null(GenresSectionController.GetUserId(null));
        Assert.Null(GenresSectionController.GetUserId(new ClaimsPrincipal(new ClaimsIdentity([new Claim("Jellyfin-UserId", "not-a-guid")]))));
    }
}
