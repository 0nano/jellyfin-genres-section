using System.Diagnostics.CodeAnalysis;
using Jellyfin.Plugin.GenresSection.Matching;
using MediaBrowser.Model.Plugins;

namespace Jellyfin.Plugin.GenresSection.Configuration;

/// <summary>
/// Plugin configuration.
/// </summary>
public class PluginConfiguration : BasePluginConfiguration
{
    /// <summary>
    /// Initializes a new instance of the <see cref="PluginConfiguration"/> class.
    /// </summary>
    public PluginConfiguration()
    {
        // Default options: the default genres are pre-filled.
        Genres = DefaultGenres.Create();
        ShowSection = true;
        SectionTitle = "Genres";
        SectionPosition = 1;
        IncludeMovies = true;
        IncludeSeries = true;
        HideEmptyGenres = true;
        ShowItemCount = true;
        BackdropMode = BackdropMode.Random;
        PatternSeparator = GenrePattern.DefaultSeparator;
    }

    /// <summary>
    /// Gets or sets the genres shown in the section, in display order.
    /// An array is used on purpose: the XML serializer replaces arrays instead of appending to them,
    /// so the defaults set in the constructor are never duplicated when the configuration is loaded.
    /// </summary>
    [SuppressMessage("Performance", "CA1819:Properties should not return arrays", Justification = "Required for XML serialization of the plugin configuration.")]
    public GenreDefinition[] Genres { get; set; }

    /// <summary>
    /// Gets or sets a value indicating whether the section is shown on the home page.
    /// </summary>
    public bool ShowSection { get; set; }

    /// <summary>
    /// Gets or sets the title of the section.
    /// </summary>
    public string SectionTitle { get; set; }

    /// <summary>
    /// Gets or sets the position of the section among the home page sections (0 = first).
    /// </summary>
    public int SectionPosition { get; set; }

    /// <summary>
    /// Gets or sets a value indicating whether movies are included.
    /// </summary>
    public bool IncludeMovies { get; set; }

    /// <summary>
    /// Gets or sets a value indicating whether series are included.
    /// </summary>
    public bool IncludeSeries { get; set; }

    /// <summary>
    /// Gets or sets a value indicating whether genres without any movie/series are hidden.
    /// </summary>
    public bool HideEmptyGenres { get; set; }

    /// <summary>
    /// Gets or sets a value indicating whether the number of movies/series is shown on the cards.
    /// </summary>
    public bool ShowItemCount { get; set; }

    /// <summary>
    /// Gets or sets how the background image of a card is chosen.
    /// </summary>
    public BackdropMode BackdropMode { get; set; }

    /// <summary>
    /// Gets or sets the separator between the variations of a genre pattern.
    /// </summary>
    public string PatternSeparator { get; set; }
}
