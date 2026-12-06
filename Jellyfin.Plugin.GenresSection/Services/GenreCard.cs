using System.Collections.Generic;

namespace Jellyfin.Plugin.GenresSection.Services;

/// <summary>
/// A genre card of the home page section.
/// </summary>
/// <param name="Id">The genre id.</param>
/// <param name="Name">The displayed name.</param>
/// <param name="MovieCount">The number of matching movies.</param>
/// <param name="SeriesCount">The number of matching series.</param>
/// <param name="Image">The background image, when one was found.</param>
/// <param name="MatchedGenres">The genre names of the library matched by the pattern.</param>
public sealed record GenreCard(string Id, string Name, int MovieCount, int SeriesCount, GenreImage? Image, IReadOnlyList<string> MatchedGenres);
