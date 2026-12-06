using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;

namespace Jellyfin.Plugin.GenresSection.Matching;

/// <summary>
/// A genre pattern: a list of variations of a genre name separated by a separator (";" by default).
/// A genre read from the metadata of a movie/series matches the pattern when it is equal to one of the
/// variations once both are normalised (case, accents, punctuation and spacing are ignored).
/// A variation can contain the <c>*</c> wildcard (e.g. <c>*fiction*</c>).
/// </summary>
public sealed class GenrePattern
{
    /// <summary>
    /// The default separator between the variations of a pattern.
    /// </summary>
    public const string DefaultSeparator = ";";

    private readonly HashSet<string> _exactVariations;
    private readonly List<string[]> _wildcardVariations;

    private GenrePattern(IReadOnlyList<string> variations, HashSet<string> exactVariations, List<string[]> wildcardVariations)
    {
        Variations = variations;
        _exactVariations = exactVariations;
        _wildcardVariations = wildcardVariations;
    }

    /// <summary>
    /// Gets the (trimmed, de-duplicated) variations of the pattern, as written by the user.
    /// </summary>
    public IReadOnlyList<string> Variations { get; }

    /// <summary>
    /// Gets a value indicating whether the pattern contains no usable variation.
    /// </summary>
    public bool IsEmpty => _exactVariations.Count == 0 && _wildcardVariations.Count == 0;

    /// <summary>
    /// Parses a pattern.
    /// </summary>
    /// <param name="pattern">The pattern, e.g. <c>Science Fiction;Science-Fiction;SF</c>.</param>
    /// <param name="separator">The separator, <c>;</c> when null or empty.</param>
    /// <returns>The parsed pattern.</returns>
    public static GenrePattern Parse(string? pattern, string? separator = DefaultSeparator)
    {
        var effectiveSeparator = string.IsNullOrEmpty(separator) ? DefaultSeparator : separator;
        var variations = new List<string>();
        var exact = new HashSet<string>(StringComparer.Ordinal);
        var wildcards = new List<string[]>();
        var seenWildcards = new HashSet<string>(StringComparer.Ordinal);

        if (!string.IsNullOrWhiteSpace(pattern))
        {
            foreach (var raw in pattern.Split(effectiveSeparator, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            {
                if (raw.Contains('*', StringComparison.Ordinal))
                {
                    var pieces = raw.Split('*').Select(Normalize).ToArray();

                    // A lone "*" would match everything: it is almost certainly a mistake, ignore it.
                    if (pieces.Any(piece => piece.Length > 0) && seenWildcards.Add(string.Join('*', pieces)))
                    {
                        wildcards.Add(pieces);
                        variations.Add(raw);
                    }

                    continue;
                }

                var normalized = Normalize(raw);
                if (normalized.Length > 0 && exact.Add(normalized))
                {
                    variations.Add(raw);
                }
            }
        }

        return new GenrePattern(variations, exact, wildcards);
    }

    /// <summary>
    /// Normalises a genre name: removes accents, lower-cases it and replaces every sequence of
    /// non alphanumeric characters by a single space ("Science-Fiction" =&gt; "science fiction").
    /// </summary>
    /// <param name="value">The value to normalise.</param>
    /// <returns>The normalised value.</returns>
    public static string Normalize(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return string.Empty;
        }

        var decomposed = value.Normalize(NormalizationForm.FormD);
        var builder = new StringBuilder(decomposed.Length);
        var pendingSpace = false;
        foreach (var c in decomposed)
        {
            var category = CharUnicodeInfo.GetUnicodeCategory(c);
            if (category == UnicodeCategory.NonSpacingMark)
            {
                continue;
            }

            if (char.IsLetterOrDigit(c))
            {
                if (pendingSpace && builder.Length > 0)
                {
                    builder.Append(' ');
                }

                pendingSpace = false;
                builder.Append(char.ToLowerInvariant(c));
            }
            else
            {
                pendingSpace = true;
            }
        }

        return builder.ToString().Normalize(NormalizationForm.FormC);
    }

    /// <summary>
    /// Checks whether a genre name read from the metadata matches this pattern.
    /// </summary>
    /// <param name="genreName">The genre name.</param>
    /// <returns><c>true</c> when the genre matches one of the variations.</returns>
    public bool Matches(string? genreName)
    {
        var normalized = Normalize(genreName);
        if (normalized.Length == 0)
        {
            return false;
        }

        if (_exactVariations.Contains(normalized))
        {
            return true;
        }

        foreach (var pieces in _wildcardVariations)
        {
            if (WildcardMatches(normalized, pieces))
            {
                return true;
            }
        }

        return false;
    }

    /// <summary>
    /// Checks whether at least one of the given genres matches this pattern.
    /// </summary>
    /// <param name="genres">The genres of an item.</param>
    /// <returns><c>true</c> when at least one genre matches.</returns>
    public bool MatchesAny(IEnumerable<string>? genres) => genres is not null && genres.Any(Matches);

    /// <summary>
    /// Matches a text against the pieces of a wildcard pattern ("a*b*c" =&gt; ["a", "b", "c"]).
    /// </summary>
    private static bool WildcardMatches(string text, string[] pieces)
    {
        var first = pieces[0];
        var last = pieces[^1];
        if (!text.StartsWith(first, StringComparison.Ordinal))
        {
            return false;
        }

        var position = first.Length;
        for (var i = 1; i < pieces.Length - 1; i++)
        {
            if (pieces[i].Length == 0)
            {
                continue;
            }

            var index = text.IndexOf(pieces[i], position, StringComparison.Ordinal);
            if (index < 0)
            {
                return false;
            }

            position = index + pieces[i].Length;
        }

        return text.Length - last.Length >= position && text.EndsWith(last, StringComparison.Ordinal);
    }
}
