using Jellyfin.Plugin.GenresSection.Web;
using Xunit;

namespace Jellyfin.Plugin.GenresSection.Tests;

public class ScriptInjectorTests
{
    private const string Html = "<!DOCTYPE html><html><head><title>Jellyfin</title></head><body><div id=\"reactRoot\"></div></body></html>";

    [Fact]
    public void Inject_AddsTheScriptOnlyBeforeTheEndOfHead()
    {
        var result = ScriptInjector.Inject(Html, "1.2.3.4");

        Assert.Contains("<script data-genres-section-plugin src=\"../GenresSection/client.js?v=1.2.3.4\" defer></script></head>", result, StringComparison.Ordinal);
        // No style sheet: the plugin only uses the classes of the web client.
        Assert.DoesNotContain("<link", result, StringComparison.Ordinal);
        Assert.DoesNotContain("client.css", result, StringComparison.Ordinal);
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
    public void Inject_WithoutHeadUsesBody()
    {
        var result = ScriptInjector.Inject("<html><body></body></html>");
        Assert.Contains("client.js", result, StringComparison.Ordinal);
        Assert.EndsWith("</body></html>", result, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("<p>x</p>")]
    // A web client chunk that embeds an HTML page in a string (e.g. session-login-index-html.xxx.chunk.js).
    [InlineData("\"use strict\";(self.webpackChunk=self.webpackChunk||[]).push([[17244],{1:function(t,e){e.default='<div id=\"loginPage\"></div></body>'}}]);")]
    [InlineData("body { color: red; } /* </head> */")]
    public void Inject_LeavesNonHtmlDocumentsUntouched(string content)
    {
        Assert.Equal(content, ScriptInjector.Inject(content));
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
