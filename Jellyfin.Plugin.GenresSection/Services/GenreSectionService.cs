using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading;
using Jellyfin.Data.Enums;
using Jellyfin.Plugin.GenresSection.Configuration;
using Jellyfin.Plugin.GenresSection.Matching;

namespace Jellyfin.Plugin.GenresSection.Services;

/// <summary>
/// Builds the home page section and the genre pages from the configuration and the libraries.
/// </summary>
public class GenreSectionService
{
    private static readonly TimeSpan _cacheDuration = TimeSpan.FromMinutes(2);

    private readonly IGenreLibrary _library;
    private readonly Func<PluginConfiguration> _configurationProvider;
    private readonly TimeProvider _timeProvider;
    private readonly ConcurrentDictionary<Guid, (long Generation, DateTimeOffset Created, IReadOnlyCollection<string> Names)> _genreNamesCache = new();
    private long _generation;

    /// <summary>
    /// Initializes a new instance of the <see cref="GenreSectionService"/> class.
    /// </summary>
    /// <param name="library">The library access.</param>
    public GenreSectionService(IGenreLibrary library)
        : this(library, () => Plugin.Instance?.Configuration ?? new PluginConfiguration(), TimeProvider.System)
    {
    }

    /// <summary>
    /// Initializes a new instance of the <see cref="GenreSectionService"/> class.
    /// </summary>
    /// <param name="library">The library access.</param>
    /// <param name="configurationProvider">Gives the current configuration.</param>
    /// <param name="timeProvider">The time provider.</param>
    public GenreSectionService(IGenreLibrary library, Func<PluginConfiguration> configurationProvider, TimeProvider timeProvider)
    {
        ArgumentNullException.ThrowIfNull(library);
        _library = library;
        _configurationProvider = configurationProvider;
        _timeProvider = timeProvider;
        _library.LibraryChanged += (_, _) => Invalidate();
    }

    /// <summary>
    /// Invalidates the cached data (library or configuration changed).
    /// </summary>
    public void Invalidate()
    {
        Interlocked.Increment(ref _generation);
        _genreNamesCache.Clear();
    }

    /// <summary>
    /// Returns the configured genres, with a unique non empty id, in display order.
    /// </summary>
    /// <param name="configuration">The configuration.</param>
    /// <returns>The genres.</returns>
    public static IReadOnlyList<GenreDefinition> GetConfiguredGenres(PluginConfiguration configuration)
    {
        ArgumentNullException.ThrowIfNull(configuration);
        var result = new List<GenreDefinition>();
        var usedIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var genre in configuration.Genres ?? [])
        {
            if (genre is null || (string.IsNullOrWhiteSpace(genre.Name) && string.IsNullOrWhiteSpace(genre.Pattern)))
            {
                continue;
            }

            var name = string.IsNullOrWhiteSpace(genre.Name) ? genre.Pattern.Split(configuration.PatternSeparator ?? GenrePattern.DefaultSeparator)[0].Trim() : genre.Name.Trim();
            var pattern = string.IsNullOrWhiteSpace(genre.Pattern) ? name : genre.Pattern;
            var baseId = Slugify(string.IsNullOrWhiteSpace(genre.Id) ? name : genre.Id);
            if (baseId.Length == 0)
            {
                baseId = "genre";
            }

            var id = baseId;
            for (var i = 2; !usedIds.Add(id); i++)
            {
                id = baseId + "-" + i.ToString(CultureInfo.InvariantCulture);
            }

            result.Add(new GenreDefinition { Id = id, Name = name, Pattern = pattern, Enabled = genre.Enabled });
        }

        return result;
    }

    /// <summary>
    /// Builds a URL friendly identifier.
    /// </summary>
    /// <param name="value">The value.</param>
    /// <returns>The slug.</returns>
    public static string Slugify(string? value) => GenrePattern.Normalize(value).Replace(' ', '-');

    /// <summary>
    /// Returns the genre names of the library matched by a pattern.
    /// </summary>
    /// <param name="pattern">The pattern.</param>
    /// <param name="libraryGenres">The genre names found in the library.</param>
    /// <returns>The matched names.</returns>
    public static IReadOnlyList<string> GetMatchingGenres(GenrePattern pattern, IEnumerable<string> libraryGenres)
    {
        ArgumentNullException.ThrowIfNull(pattern);
        return libraryGenres.Where(pattern.Matches).OrderBy(n => n, StringComparer.OrdinalIgnoreCase).ToArray();
    }

    /// <summary>
    /// Builds the home page section for a user.
    /// </summary>
    /// <param name="userId">The user id.</param>
    /// <returns>The section.</returns>
    public GenreSection GetSection(Guid userId)
    {
        var configuration = _configurationProvider();
        var title = string.IsNullOrWhiteSpace(configuration.SectionTitle) ? "Genres" : configuration.SectionTitle.Trim();
        var position = Math.Max(0, configuration.SectionPosition);
        var itemTypes = GetItemTypes(configuration);
        if (!configuration.ShowSection || itemTypes.Count == 0)
        {
            return new GenreSection(false, title, position, configuration.ShowItemCount, []);
        }

        var libraryGenres = GetLibraryGenres(userId);
        var cards = new List<GenreCard>();
        foreach (var genre in GetConfiguredGenres(configuration).Where(g => g.Enabled))
        {
            var matched = GetMatchingGenres(GenrePattern.Parse(genre.Pattern, configuration.PatternSeparator), libraryGenres);
            var movieCount = configuration.IncludeMovies && matched.Count > 0 ? _library.CountItems(userId, BaseItemKind.Movie, matched) : 0;
            var seriesCount = configuration.IncludeSeries && matched.Count > 0 ? _library.CountItems(userId, BaseItemKind.Series, matched) : 0;
            if (configuration.HideEmptyGenres && movieCount + seriesCount == 0)
            {
                continue;
            }

            var image = movieCount + seriesCount > 0 ? _library.FindImage(userId, itemTypes, matched, configuration.BackdropMode) : null;
            cards.Add(new GenreCard(genre.Id, genre.Name, movieCount, seriesCount, image, matched));
        }

        return new GenreSection(true, title, position, configuration.ShowItemCount, cards);
    }

    /// <summary>
    /// Gets the movies and the series of a genre, separately.
    /// </summary>
    /// <param name="userId">The user id.</param>
    /// <param name="genreId">The genre id.</param>
    /// <returns>The items or null when the genre is unknown.</returns>
    public GenreItems? GetGenreItems(Guid userId, string genreId)
    {
        var configuration = _configurationProvider();
        var genre = GetConfiguredGenres(configuration)
            .FirstOrDefault(g => string.Equals(g.Id, genreId, StringComparison.OrdinalIgnoreCase))
            ?? GetConfiguredGenres(configuration).FirstOrDefault(g => string.Equals(g.Id, Slugify(genreId), StringComparison.OrdinalIgnoreCase));
        if (genre is null)
        {
            return null;
        }

        var itemTypes = GetItemTypes(configuration);
        var matched = itemTypes.Count == 0
            ? []
            : GetMatchingGenres(GenrePattern.Parse(genre.Pattern, configuration.PatternSeparator), GetLibraryGenres(userId));

        var movies = configuration.IncludeMovies ? _library.GetItems(userId, BaseItemKind.Movie, matched) : [];
        var series = configuration.IncludeSeries ? _library.GetItems(userId, BaseItemKind.Series, matched) : [];
        return new GenreItems(genre.Id, genre.Name, matched, configuration.IncludeMovies, configuration.IncludeSeries, movies, series);
    }

    /// <summary>
    /// Analyses genre patterns against the genres found in the libraries visible by a user.
    /// </summary>
    /// <param name="userId">The user id.</param>
    /// <param name="genres">The genres to analyse.</param>
    /// <param name="separator">The separator of the variations.</param>
    /// <returns>The analysis.</returns>
    public GenreAnalysis Analyze(Guid userId, IEnumerable<GenreDefinition> genres, string? separator)
    {
        ArgumentNullException.ThrowIfNull(genres);
        var libraryGenres = GetLibraryGenres(userId).OrderBy(n => n, StringComparer.OrdinalIgnoreCase).ToArray();
        var matchedAll = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var entries = new List<GenreAnalysisEntry>();
        foreach (var genre in genres)
        {
            var pattern = GenrePattern.Parse(genre?.Pattern, separator);
            var matched = GetMatchingGenres(pattern, libraryGenres);
            matchedAll.UnionWith(matched);
            entries.Add(new GenreAnalysisEntry(genre?.Name ?? string.Empty, genre?.Pattern ?? string.Empty, pattern.Variations, matched));
        }

        return new GenreAnalysis(entries, libraryGenres, libraryGenres.Where(g => !matchedAll.Contains(g)).ToArray());
    }

    private static List<BaseItemKind> GetItemTypes(PluginConfiguration configuration)
    {
        var types = new List<BaseItemKind>(2);
        if (configuration.IncludeMovies)
        {
            types.Add(BaseItemKind.Movie);
        }

        if (configuration.IncludeSeries)
        {
            types.Add(BaseItemKind.Series);
        }

        return types;
    }

    private IReadOnlyCollection<string> GetLibraryGenres(Guid userId)
    {
        var generation = Interlocked.Read(ref _generation);
        var now = _timeProvider.GetUtcNow();
        if (_genreNamesCache.TryGetValue(userId, out var cached)
            && cached.Generation == generation
            && now - cached.Created < _cacheDuration)
        {
            return cached.Names;
        }

        // Always ask for movies and series so that the cache does not depend on the configuration.
        var names = _library.GetGenreNames(userId, [BaseItemKind.Movie, BaseItemKind.Series]);
        _genreNamesCache[userId] = (generation, now, names);
        return names;
    }
}
