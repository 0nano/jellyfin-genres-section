using System.Collections.Generic;
using Jellyfin.Plugin.GenresSection.Configuration;

namespace Jellyfin.Plugin.GenresSection.Services;

/// <summary>
/// Request of an analysis of (possibly unsaved) genre patterns.
/// </summary>
public sealed class AnalyzeRequest
{
    /// <summary>
    /// Gets or sets the genres to analyse.
    /// </summary>
    public IReadOnlyList<GenreDefinition> Genres { get; set; } = [];

    /// <summary>
    /// Gets or sets the separator of the variations.
    /// </summary>
    public string? Separator { get; set; }
}
