namespace Jellyfin.Plugin.GenresSection.Web;

/// <summary>
/// The payload File Transformation sends to <see cref="ScriptInjector.TransformIndexHtml"/>.
/// </summary>
public sealed class TransformationPayload
{
    /// <summary>
    /// Gets or sets the current content of the file.
    /// </summary>
    public string? Contents { get; set; }
}
