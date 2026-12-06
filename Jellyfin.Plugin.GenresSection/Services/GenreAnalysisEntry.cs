using System.Collections.Generic;

namespace Jellyfin.Plugin.GenresSection.Services;

/// <summary>
/// Analysis of one configured genre.
/// </summary>
/// <param name="Name">The genre name.</param>
/// <param name="Pattern">The pattern.</param>
/// <param name="Variations">The variations parsed from the pattern.</param>
/// <param name="Matched">The library genres matched by the pattern.</param>
public sealed record GenreAnalysisEntry(string Name, string Pattern, IReadOnlyList<string> Variations, IReadOnlyList<string> Matched);
