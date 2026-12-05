using Jellyfin.Plugin.GenresSection.Matching;
using Xunit;

namespace Jellyfin.Plugin.GenresSection.Tests;

public class GenrePatternTests
{
    [Theory]
    [InlineData("Science-Fiction", "science fiction")]
    [InlineData("  Science   Fiction ", "science fiction")]
    [InlineData("ÉPOUVANTE-Horreur", "epouvante horreur")]
    [InlineData("Action & Adventure", "action adventure")]
    [InlineData("Sci-Fi", "sci fi")]
    [InlineData("Comédie", "comedie")]
    [InlineData("", "")]
    [InlineData(null, "")]
    [InlineData("--", "")]
    public void Normalize_IgnoresCaseAccentsAndPunctuation(string? input, string expected)
    {
        Assert.Equal(expected, GenrePattern.Normalize(input));
    }

    [Theory]
    [InlineData("Science Fiction")]
    [InlineData("science-fiction")]
    [InlineData("SCIENCE FICTION")]
    [InlineData("Sci-Fi")]
    [InlineData("SF")]
    public void Matches_AnyVariationOfThePattern(string genre)
    {
        var pattern = GenrePattern.Parse("Science Fiction;Science-Fiction;Sci-Fi;SF");
        Assert.True(pattern.Matches(genre));
    }

    [Theory]
    [InlineData("Fiction")]
    [InlineData("Science")]
    [InlineData("Fantasy")]
    [InlineData("")]
    [InlineData(null)]
    public void DoesNotMatch_PartialOrOtherGenres(string? genre)
    {
        var pattern = GenrePattern.Parse("Science Fiction;Sci-Fi;SF");
        Assert.False(pattern.Matches(genre));
    }

    [Fact]
    public void Parse_TrimsIgnoresEmptyEntriesAndDeduplicates()
    {
        var pattern = GenrePattern.Parse(" Horror ; ;Horreur;;horror;HORREUR ");
        Assert.Equal(new[] { "Horror", "Horreur" }, pattern.Variations);
        Assert.False(pattern.IsEmpty);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData(" ; ; ")]
    [InlineData("*")]
    [InlineData("**;-")]
    public void Parse_EmptyPatterns(string? input)
    {
        var pattern = GenrePattern.Parse(input);
        Assert.True(pattern.IsEmpty);
        Assert.False(pattern.Matches("Action"));
    }

    [Fact]
    public void Parse_SupportsACustomSeparator()
    {
        var pattern = GenrePattern.Parse("Thriller|Suspense", "|");
        Assert.True(pattern.Matches("suspense"));
        Assert.True(pattern.Matches("Thriller"));

        // With the default separator the whole string is one variation.
        Assert.False(GenrePattern.Parse("Thriller|Suspense").Matches("Suspense"));
    }

    [Fact]
    public void Parse_FallsBackOnTheDefaultSeparator()
    {
        Assert.True(GenrePattern.Parse("War;Guerre", null).Matches("guerre"));
        Assert.True(GenrePattern.Parse("War;Guerre", string.Empty).Matches("guerre"));
    }

    [Theory]
    [InlineData("*fiction*", "Science Fiction", true)]
    [InlineData("*fiction*", "Fiction historique", true)]
    [InlineData("*fiction*", "Action", false)]
    [InlineData("anim*", "Animation", true)]
    [InlineData("anim*", "Anime", true)]
    [InlineData("anim*", "Film d'animation", false)]
    [InlineData("*horreur", "Épouvante-Horreur", true)]
    [InlineData("*horreur", "Horreur gothique", false)]
    [InlineData("sci*fi", "Sci-Fi", true)]
    [InlineData("sci*fi", "Science Fiction", false)]
    [InlineData("a*b*c", "abc", true)]
    [InlineData("a*b*c", "ac", false)]
    [InlineData("ab*ba", "aba", false)]
    public void Matches_Wildcards(string variation, string genre, bool expected)
    {
        Assert.Equal(expected, GenrePattern.Parse(variation).Matches(genre));
    }

    [Fact]
    public void MatchesAny_ChecksAllTheGenresOfAnItem()
    {
        var pattern = GenrePattern.Parse("Horror;Horreur");
        Assert.True(pattern.MatchesAny(new[] { "Comedy", "Horreur" }));
        Assert.False(pattern.MatchesAny(new[] { "Comedy", "Drama" }));
        Assert.False(pattern.MatchesAny(null));
    }
}
