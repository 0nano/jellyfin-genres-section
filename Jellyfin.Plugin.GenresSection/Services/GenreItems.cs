using System.Collections.Generic;
using MediaBrowser.Model.Dto;

namespace Jellyfin.Plugin.GenresSection.Services;

/// <summary>
/// The content of the genre page: movies and series are kept separated.
/// </summary>
/// <param name="Id">The genre id.</param>
/// <param name="Name">The displayed name.</param>
/// <param name="MatchedGenres">The genre names of the library matched by the pattern.</param>
/// <param name="IncludeMovies">Whether movies are part of the section.</param>
/// <param name="IncludeSeries">Whether series are part of the section.</param>
/// <param name="Movies">The movies.</param>
/// <param name="Series">The series.</param>
public sealed record GenreItems(
    string Id,
    string Name,
    IReadOnlyList<string> MatchedGenres,
    bool IncludeMovies,
    bool IncludeSeries,
    IReadOnlyList<BaseItemDto> Movies,
    IReadOnlyList<BaseItemDto> Series);
