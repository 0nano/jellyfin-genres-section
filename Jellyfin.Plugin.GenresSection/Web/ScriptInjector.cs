using System;
using System.Globalization;

namespace Jellyfin.Plugin.GenresSection.Web;

/// <summary>
/// Adds the client script of the plugin to the index.html of the web client.
/// The operation is idempotent: a marker prevents the script from being added twice
/// (e.g. by File Transformation and by the fallback middleware).
/// </summary>
public static class ScriptInjector
{
    /// <summary>
    /// The marker added to the injected tags.
    /// </summary>
    public const string Marker = "data-genres-section-plugin";

    /// <summary>
    /// Gets the plugin version used for cache busting.
    /// </summary>
    public static string Version { get; } = typeof(ScriptInjector).Assembly.GetName().Version?.ToString() ?? "0";

    /// <summary>
    /// Builds the tags to add to the page.
    /// </summary>
    /// <param name="version">The version used for cache busting.</param>
    /// <returns>The HTML tags.</returns>
    public static string BuildTags(string version)
    {
        // Relative URL: index.html is served from {baseUrl}/web/, so "../GenresSection/..." works with or without a base URL.
        // No style sheet: the plugin only uses the classes of the web client.
        var v = Uri.EscapeDataString(version);
        return string.Format(
            CultureInfo.InvariantCulture,
            "<script {0} src=\"../GenresSection/client.js?v={1}\" defer></script>",
            Marker,
            v);
    }

    /// <summary>
    /// Adds the tags to the HTML document.
    /// </summary>
    /// <param name="html">The index.html content.</param>
    /// <returns>The transformed content.</returns>
    public static string Inject(string? html) => Inject(html, Version);

    /// <summary>
    /// Adds the tags to the HTML document.
    /// </summary>
    /// <param name="html">The index.html content.</param>
    /// <param name="version">The version used for cache busting.</param>
    /// <returns>The transformed content.</returns>
    public static string Inject(string? html, string version)
    {
        if (string.IsNullOrEmpty(html) || html.Contains(Marker, StringComparison.Ordinal))
        {
            return html ?? string.Empty;
        }

        // Only a real HTML document is modified: anything else (a script, a style sheet...) is returned untouched.
        var index = html.LastIndexOf("</head>", StringComparison.OrdinalIgnoreCase);
        if (index < 0)
        {
            index = html.LastIndexOf("</body>", StringComparison.OrdinalIgnoreCase);
        }

        if (index < 0 || !LooksLikeHtmlDocument(html))
        {
            return html;
        }

        return html.Insert(index, BuildTags(version));
    }

    private static bool LooksLikeHtmlDocument(string content)
    {
        var start = content.AsSpan().TrimStart();
        return start.StartsWith("<!doctype html", StringComparison.OrdinalIgnoreCase)
            || start.StartsWith("<html", StringComparison.OrdinalIgnoreCase)
            || start.StartsWith("<head", StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// Callback invoked by the File Transformation plugin (by reflection).
    /// </summary>
    /// <param name="payload">The payload: an object with a <c>contents</c> property.</param>
    /// <returns>The transformed content.</returns>
    public static string TransformIndexHtml(TransformationPayload payload)
    {
        ArgumentNullException.ThrowIfNull(payload);
        return Inject(payload.Contents);
    }
}
