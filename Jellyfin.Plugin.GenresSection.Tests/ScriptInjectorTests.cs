using Jellyfin.Plugin.GenresSection.Web;
using Xunit;

namespace Jellyfin.Plugin.GenresSection.Tests;

public class ScriptInjectorTests
{
    private const string Html = "<!DOCTYPE html><html><head><title>Jellyfin</title></head><body><div id=\"reactRoot\"></div></body></html>";

    [Fact]
    public void Inject_AddsTheScriptAndStyleBeforeTheEndOfHead()
    {
        var result = ScriptInjector.Inject(Html, "1.2.3.4");

        Assert.Contains("<script data-genres-section-plugin src=\"../GenresSection/client.js?v=1.2.3.4\" defer></script></head>", result, StringComparison.Ordinal);
        Assert.Contains("<link rel=\"stylesheet\" data-genres-section-plugin href=\"../GenresSection/client.css?v=1.2.3.4\" />", result, StringComparison.Ordinal);
        Assert.StartsWith("<!DOCTYPE html><html><head><title>Jellyfin</title>", result, StringComparison.Ordinal);
    }

    [Fact]
    public void Inject_IsIdempotent()
    {
        var once = ScriptInjector.Inject(Html);
        var twice = ScriptInjector.Inject(once);
        Assert.Equal(once, twice);
    }

    [Fact]
    public void Inject_WithoutHeadUsesBodyOrAppends()
    {
        Assert.Contains("client.js", ScriptInjector.Inject("<body></body>"), StringComparison.Ordinal);
        Assert.EndsWith("</body>", ScriptInjector.Inject("<body></body>"), StringComparison.Ordinal);
        Assert.StartsWith("<p>x</p><link", ScriptInjector.Inject("<p>x</p>"), StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    public void Inject_EmptyContentIsLeftUntouched(string? html)
    {
        Assert.Equal(string.Empty, ScriptInjector.Inject(html));
    }

    [Fact]
    public void TransformIndexHtml_IsTheFileTransformationCallback()
    {
        var result = ScriptInjector.TransformIndexHtml(new TransformationPayload { Contents = Html });
        Assert.Contains(ScriptInjector.Marker, result, StringComparison.Ordinal);
    }

    [Fact]
    public void Version_IsTheAssemblyVersion()
    {
        Assert.Equal(typeof(Plugin).Assembly.GetName().Version!.ToString(), ScriptInjector.Version);
    }
}
