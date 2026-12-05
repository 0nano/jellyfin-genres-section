namespace Jellyfin.Plugin.GenresSection.Configuration;

/// <summary>
/// A genre shown as a card in the home page section.
/// </summary>
public class GenreDefinition
{
    /// <summary>
    /// Gets or sets the stable identifier of the genre (used in URLs).
    /// </summary>
    public string Id { get; set; } = string.Empty;

    /// <summary>
    /// Gets or sets the name displayed on the card.
    /// </summary>
    public string Name { get; set; } = string.Empty;

    /// <summary>
    /// Gets or sets the pattern: the variations of the genre name, separated by the configured
    /// separator (";" by default), e.g. <c>Science Fiction;Science-Fiction;Sci-Fi;SF</c>.
    /// </summary>
    public string Pattern { get; set; } = string.Empty;

    /// <summary>
    /// Gets or sets a value indicating whether the genre is shown.
    /// </summary>
    public bool Enabled { get; set; } = true;
}
