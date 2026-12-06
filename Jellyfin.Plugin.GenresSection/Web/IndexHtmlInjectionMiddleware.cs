using System;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;
using Microsoft.Net.Http.Headers;

namespace Jellyfin.Plugin.GenresSection.Web;

/// <summary>
/// Fallback used when the File Transformation plugin is not installed: adds the client script to
/// the index.html of the web client while it is served (the files on disk are never modified).
/// </summary>
public sealed class IndexHtmlInjectionMiddleware
{
    private readonly RequestDelegate _next;
    private readonly ILogger<IndexHtmlInjectionMiddleware> _logger;

    /// <summary>
    /// Initializes a new instance of the <see cref="IndexHtmlInjectionMiddleware"/> class.
    /// </summary>
    /// <param name="next">The next middleware.</param>
    /// <param name="logger">The logger.</param>
    public IndexHtmlInjectionMiddleware(RequestDelegate next, ILogger<IndexHtmlInjectionMiddleware> logger)
    {
        _next = next;
        _logger = logger;
    }

    /// <summary>
    /// Gets or sets a function telling whether the middleware must stay passive (File Transformation does the job).
    /// </summary>
    internal static Func<bool> IsDisabled { get; set; } = () => FileTransformationIntegration.IsRegistered;

    /// <summary>
    /// Tells whether a request path targets the index.html of the web client
    /// (<c>/web</c>, <c>/web/</c>, <c>/web/index.html</c>, possibly behind a base URL).
    /// </summary>
    /// <param name="path">The request path.</param>
    /// <returns><c>true</c> for the index page.</returns>
    public static bool IsIndexHtmlPath(string? path)
    {
        if (string.IsNullOrEmpty(path))
        {
            return false;
        }

        return path.EndsWith("/web/", StringComparison.OrdinalIgnoreCase)
            || path.EndsWith("/web/index.html", StringComparison.OrdinalIgnoreCase)
            || path.EndsWith("/web", StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// Processes a request.
    /// </summary>
    /// <param name="context">The HTTP context.</param>
    /// <returns>A task.</returns>
    public async Task InvokeAsync(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        var path = context.Request.PathBase.Add(context.Request.Path).Value;
        if (!HttpMethods.IsGet(context.Request.Method) || !IsIndexHtmlPath(path) || IsDisabled())
        {
            await _next(context).ConfigureAwait(false);
            return;
        }

        // Ask for an uncompressed, complete (non 304) response that can be modified.
        context.Request.Headers.Remove(HeaderNames.AcceptEncoding);
        context.Request.Headers.Remove(HeaderNames.IfNoneMatch);
        context.Request.Headers.Remove(HeaderNames.IfModifiedSince);

        var originalBody = context.Response.Body;
        using var buffer = new MemoryStream();
        context.Response.Body = buffer;
        try
        {
            await _next(context).ConfigureAwait(false);

            buffer.Position = 0;
            var contentType = context.Response.ContentType ?? string.Empty;
            var isHtml = context.Response.StatusCode == StatusCodes.Status200OK
                && contentType.Contains("text/html", StringComparison.OrdinalIgnoreCase)
                && !context.Response.Headers.ContainsKey(HeaderNames.ContentEncoding);

            if (!isHtml)
            {
                context.Response.Body = originalBody;
                await buffer.CopyToAsync(originalBody).ConfigureAwait(false);
                return;
            }

            string html;
            using (var reader = new StreamReader(buffer, Encoding.UTF8, true, 4096, leaveOpen: true))
            {
                html = await reader.ReadToEndAsync().ConfigureAwait(false);
            }

            var bytes = Encoding.UTF8.GetBytes(ScriptInjector.Inject(html));
            context.Response.Body = originalBody;
            context.Response.ContentLength = bytes.Length;
            context.Response.Headers.Remove(HeaderNames.ETag);
            context.Response.Headers.Remove(HeaderNames.LastModified);
            context.Response.Headers[HeaderNames.CacheControl] = "no-cache";
            await originalBody.WriteAsync(bytes).ConfigureAwait(false);
        }
        catch (Exception ex) when (!context.Response.HasStarted && buffer.Length == 0)
        {
            _logger.LogError(ex, "Error while serving index.html");
            context.Response.Body = originalBody;
            throw;
        }
        finally
        {
            context.Response.Body = originalBody;
        }
    }
}
