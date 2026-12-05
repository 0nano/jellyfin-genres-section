using System.Collections.Generic;

namespace Jellyfin.Plugin.GenresSection.Services;

/// <summary>
/// Result of the analysis of the configured patterns against the genres found in the libraries.
/// </summary>
/// <param name="Genres">For each configured genre (same order), the library genres it matches.</param>
/// <param name="LibraryGenres">All the genres found in the movies/series of the libraries.</param>
/// <param name="Unmatched">The library genres matched by no configured genre.</param>
public sealed record GenreAnalysis(IReadOnlyList<GenreAnalysisEntry> Genres, IReadOnlyList<string> LibraryGenres, IReadOnlyList<string> Unmatched);
