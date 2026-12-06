namespace Jellyfin.Plugin.GenresSection.Configuration;

/// <summary>
/// How the background image of a genre card is chosen.
/// </summary>
public enum BackdropMode
{
    /// <summary>
    /// A random movie/series of the genre.
    /// </summary>
    Random,

    /// <summary>
    /// The most recently added movie/series of the genre.
    /// </summary>
    Latest,

    /// <summary>
    /// The best rated movie/series of the genre.
    /// </summary>
    TopRated
}
