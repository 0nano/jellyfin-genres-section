using System.IO.Compression;
using System.Net;
using System.Net.Http.Headers;
using Jellyfin.Plugin.GenresSection.Web;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Xunit;

namespace Jellyfin.Plugin.GenresSection.Tests;

/// <summary>
/// Runs the fallback middleware in a pipeline built like the one of Jellyfin (Startup.cs): base URL mapping,
/// response compression, default files and static files for /web.
/// </summary>
[Collection(StaticStateCollection.Name)]
public sealed class IndexHtmlInjectionMiddlewareTests : IAsyncLifetime
{
    private const string IndexHtml = "<!DOCTYPE html><html><head><title>Jellyfin</title></head><body><div id=\"reactRoot\"></div>" + "<!-- padding to make compression worthwhile ------------------------------------------------ -->" + "</body></html>";

    private readonly string _webPath = Path.Combine(Path.GetTempPath(), "gs-web-" + Guid.NewGuid().ToString("N"));
    private IHost? _host;

    public async ValueTask InitializeAsync()
    {
        Directory.CreateDirectory(_webPath);
        await File.WriteAllTextAsync(Path.Combine(_webPath, "index.html"), IndexHtml);
        await File.WriteAllTextAsync(Path.Combine(_webPath, "main.js"), "console.log('main');");
        IndexHtmlInjectionMiddleware.IsDisabled = () => FileTransformationIntegration.IsRegistered;
        FileTransformationIntegration.Reset();
    }

    public async ValueTask DisposeAsync()
    {
        IndexHtmlInjectionMiddleware.IsDisabled = () => FileTransformationIntegration.IsRegistered;
        if (_host is not null)
        {
            await _host.StopAsync();
            _host.Dispose();
        }

        Directory.Delete(_webPath, true);
    }

    private async Task<HttpClient> CreateClientAsync(string baseUrl = "")
    {
        _host = await new HostBuilder()
            .ConfigureWebHost(web =>
            {
                web.UseTestServer();
                web.ConfigureServices(services =>
                {
                    // What PluginServiceRegistrator registers.
                    services.AddTransient<IStartupFilter, IndexHtmlInjectionStartupFilter>();
                    services.AddResponseCompression(options =>
                    {
                        options.EnableForHttps = true;
                        options.MimeTypes = ResponseCompressionDefaults.MimeTypes.Concat(["text/html"]);
                    });
                });
                web.Configure(app =>
                {
                    app.Map(baseUrl, mainApp =>
                    {
                        mainApp.UseResponseCompression();
                        var provider = new PhysicalFileProvider(_webPath);
                        mainApp.UseDefaultFiles(new DefaultFilesOptions { FileProvider = provider, RequestPath = "/web" });
                        mainApp.UseStaticFiles(new StaticFileOptions
                        {
                            FileProvider = provider,
                            RequestPath = "/web",
                            OnPrepareResponse = ctx =>
                            {
                                if (ctx.File.Name == "index.html")
                                {
                                    ctx.Context.Response.Headers.CacheControl = "no-cache";
                                }
                            }
                        });
                    });
                });
            })
            .StartAsync();
        return _host.GetTestClient();
    }

    private static async Task<string> ReadBodyAsync(HttpResponseMessage response)
    {
        var bytes = await response.Content.ReadAsByteArrayAsync();
        if (response.Content.Headers.ContentEncoding.Contains("gzip"))
        {
            using var gzip = new GZipStream(new MemoryStream(bytes), CompressionMode.Decompress);
            using var reader = new StreamReader(gzip);
            return await reader.ReadToEndAsync();
        }

        return System.Text.Encoding.UTF8.GetString(bytes);
    }

    [Theory]
    [InlineData("/web/")]
    [InlineData("/web/index.html")]
    public async Task IndexHtml_GetsTheScript(string path)
    {
        var client = await CreateClientAsync();

        var response = await client.GetAsync(path);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await ReadBodyAsync(response);
        Assert.Contains("../GenresSection/client.js", body, StringComparison.Ordinal);
        Assert.Contains("<div id=\"reactRoot\"></div>", body, StringComparison.Ordinal);
        Assert.Equal(body.Length, response.Content.Headers.ContentLength);
    }

    [Fact]
    public async Task IndexHtml_WorksWithACompressingClient()
    {
        var client = await CreateClientAsync();
        var request = new HttpRequestMessage(HttpMethod.Get, "/web/index.html");
        request.Headers.AcceptEncoding.Add(new StringWithQualityHeaderValue("gzip"));
        request.Headers.AcceptEncoding.Add(new StringWithQualityHeaderValue("br"));

        var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Contains("client.js", await ReadBodyAsync(response), StringComparison.Ordinal);
    }

    [Fact]
    public async Task IndexHtml_IsNeverAnsweredWithAStaleNotModified()
    {
        var client = await CreateClientAsync();
        var first = await client.GetAsync("/web/index.html");
        var request = new HttpRequestMessage(HttpMethod.Get, "/web/index.html");
        request.Headers.TryAddWithoutValidation("If-None-Match", "\"anything\"");
        request.Headers.TryAddWithoutValidation("If-Modified-Since", DateTimeOffset.UtcNow.AddDays(1).ToString("R"));

        var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Contains("client.js", await ReadBodyAsync(response), StringComparison.Ordinal);
        Assert.Null(first.Headers.ETag);
    }

    [Fact]
    public async Task IndexHtml_WorksBehindABaseUrl()
    {
        var client = await CreateClientAsync("/jellyfin");

        var response = await client.GetAsync("/jellyfin/web/");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Contains("client.js", await ReadBodyAsync(response), StringComparison.Ordinal);
    }

    [Fact]
    public async Task OtherFiles_AreNotModified()
    {
        var client = await CreateClientAsync();

        var response = await client.GetAsync("/web/main.js");

        Assert.Equal("console.log('main');", await ReadBodyAsync(response));
    }

    [Fact]
    public async Task MissingFile_StaysA404()
    {
        var client = await CreateClientAsync();
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/web/nothing.html")).StatusCode);
    }

    [Fact]
    public async Task IndexHtml_AlreadyContainingTheScriptIsNotChangedAgain()
    {
        await File.WriteAllTextAsync(Path.Combine(_webPath, "index.html"), ScriptInjector.Inject(IndexHtml));
        var client = await CreateClientAsync();

        var body = await ReadBodyAsync(await client.GetAsync("/web/"));

        Assert.Equal(ScriptInjector.Inject(IndexHtml), body);
    }

    [Fact]
    public async Task Middleware_StaysPassiveWhenFileTransformationDoesTheJob()
    {
        IndexHtmlInjectionMiddleware.IsDisabled = () => true;
        var client = await CreateClientAsync();

        var body = await ReadBodyAsync(await client.GetAsync("/web/index.html"));

        Assert.Equal(IndexHtml, body);
    }

    [Theory]
    [InlineData("/web", true)]
    [InlineData("/web/", true)]
    [InlineData("/web/index.html", true)]
    [InlineData("/WEB/INDEX.HTML", true)]
    [InlineData("/jf/web/", true)]
    [InlineData("/web/main.js", false)]
    [InlineData("/web/configurationpage", false)]
    [InlineData("/GenresSection/Genre", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void IsIndexHtmlPath(string? path, bool expected)
    {
        Assert.Equal(expected, IndexHtmlInjectionMiddleware.IsIndexHtmlPath(path));
    }
}
