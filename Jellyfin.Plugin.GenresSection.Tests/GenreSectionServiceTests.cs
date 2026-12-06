using Jellyfin.Data.Enums;
using Jellyfin.Plugin.GenresSection.Configuration;
using Jellyfin.Plugin.GenresSection.Services;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace Jellyfin.Plugin.GenresSection.Tests;

public class GenreSectionServiceTests
{
    private readonly Guid _user = Guid.NewGuid();
    private readonly FakeGenreLibrary _library = new();
    private readonly FakeTimeProvider _time = new();
    private PluginConfiguration _configuration = new();

    public GenreSectionServiceTests()
    {
        _library.Users.Add(_user);
        _library.Add("Alien", BaseItemKind.Movie, "Horror", "Science Fiction");
        _library.Add("The Thing", BaseItemKind.Movie, "Horreur", "Science-Fiction");
        _library.Add("Halloween", BaseItemKind.Movie, "Épouvante-horreur");
        _library.Add("Superbad", BaseItemKind.Movie, "Comedy");
        _library.Add("The Expanse", BaseItemKind.Series, "Sci-Fi & Fantasy", "Drama");
        _library.Add("Stranger Things", BaseItemKind.Series, "Sci-Fi & Fantasy", "Horror", "Mystery");
        _library.Add("Friends", BaseItemKind.Series, "Comédie");
        _library.Add("Some Episode", BaseItemKind.Episode, "Horror");
    }

    private GenreSectionService CreateService() => new(_library, () => _configuration, _time);

    [Fact]
    public void Section_ContainsOneCardPerGenreWithItems_InConfiguredOrder()
    {
        var section = CreateService().GetSection(_user);

        Assert.True(section.Enabled);
        Assert.Equal("Genres", section.Title);
        var names = section.Genres.Select(g => g.Name).ToArray();
        Assert.Equal(new[] { "Comédie", "Drame", "Fantastique", "Horreur", "Mystère", "Science-Fiction" }, names);
    }

    [Fact]
    public void Section_CountsMoviesAndSeriesSeparately_UsingThePatterns()
    {
        var section = CreateService().GetSection(_user);

        var horror = section.Genres.Single(g => g.Id == "horreur");
        Assert.Equal(3, horror.MovieCount);   // Horror, Horreur, Épouvante-horreur
        Assert.Equal(1, horror.SeriesCount);  // Stranger Things (episodes are ignored)
        Assert.Equal(new[] { "Épouvante-horreur", "Horreur", "Horror" }.Order(), horror.MatchedGenres.Order());

        var scifi = section.Genres.Single(g => g.Id == "science-fiction");
        Assert.Equal(2, scifi.MovieCount);
        Assert.Equal(2, scifi.SeriesCount);

        var comedy = section.Genres.Single(g => g.Id == "comedie");
        Assert.Equal(1, comedy.MovieCount);
        Assert.Equal(1, comedy.SeriesCount);
    }

    [Fact]
    public void Section_CardsHaveABackgroundImageFromTheGenre()
    {
        var section = CreateService().GetSection(_user);

        var horror = section.Genres.Single(g => g.Id == "horreur");
        Assert.NotNull(horror.Image);
        var item = _library.Items.Single(i => i.Id == horror.Image!.ItemId);
        Assert.Contains(item.Genres, g => horror.MatchedGenres.Contains(g));
    }

    [Fact]
    public void Section_EmptyGenresCanBeShown()
    {
        _configuration.HideEmptyGenres = false;

        var section = CreateService().GetSection(_user);

        Assert.Equal(_configuration.Genres.Length, section.Genres.Count);
        var western = section.Genres.Single(g => g.Id == "western");
        Assert.Equal(0, western.MovieCount + western.SeriesCount);
        Assert.Null(western.Image);
    }

    [Fact]
    public void Section_DisabledGenresAreSkipped()
    {
        _configuration.Genres.Single(g => g.Id == "horreur").Enabled = false;

        var section = CreateService().GetSection(_user);

        Assert.DoesNotContain(section.Genres, g => g.Id == "horreur");
    }

    [Fact]
    public void Section_AddedAndRemovedGenresAreTakenIntoAccount()
    {
        _configuration.Genres =
        [
            new GenreDefinition { Name = "Frissons", Pattern = "horror;*horreur" },
            new GenreDefinition { Name = "Rire", Pattern = "Comedy;Comédie" }
        ];

        var section = CreateService().GetSection(_user);

        Assert.Equal(new[] { "frissons", "rire" }, section.Genres.Select(g => g.Id));
        Assert.Equal(3, section.Genres[0].MovieCount);
    }

    [Fact]
    public void Section_MoviesOrSeriesCanBeExcluded()
    {
        _configuration.IncludeSeries = false;
        var section = CreateService().GetSection(_user);
        Assert.All(section.Genres, g => Assert.Equal(0, g.SeriesCount));
        Assert.DoesNotContain(section.Genres, g => g.Id == "mystere"); // Only a series has it

        _configuration.IncludeSeries = true;
        _configuration.IncludeMovies = false;
        section = CreateService().GetSection(_user);
        Assert.All(section.Genres, g => Assert.Equal(0, g.MovieCount));

        _configuration.IncludeSeries = false;
        section = CreateService().GetSection(_user);
        Assert.False(section.Enabled);
        Assert.Empty(section.Genres);
    }

    [Fact]
    public void Section_CanBeDisabled()
    {
        _configuration.ShowSection = false;
        var section = CreateService().GetSection(_user);
        Assert.False(section.Enabled);
        Assert.Empty(section.Genres);
    }

    [Fact]
    public void Section_TitleAndPositionComeFromTheConfiguration()
    {
        _configuration.SectionTitle = "  Par genre ";
        _configuration.SectionPosition = -4;
        _configuration.ShowItemCount = false;

        var section = CreateService().GetSection(_user);

        Assert.Equal("Par genre", section.Title);
        Assert.Equal(0, section.Position);
        Assert.False(section.ShowItemCount);
    }

    [Fact]
    public void Section_OnlyShowsWhatTheUserCanSee()
    {
        var otherUser = Guid.NewGuid();
        _library.Users.Add(otherUser);
        _library.Items.Add(new FakeGenreLibrary.FakeItem(Guid.NewGuid(), "Private western", BaseItemKind.Movie, ["Western"], true, otherUser));

        Assert.DoesNotContain(CreateService().GetSection(_user).Genres, g => g.Id == "western");
        Assert.Contains(CreateService().GetSection(otherUser).Genres, g => g.Id == "western");
    }

    [Fact]
    public void Section_UsesTheConfiguredSeparator()
    {
        _configuration.PatternSeparator = "|";
        _configuration.Genres = [new GenreDefinition { Id = "peur", Name = "Peur", Pattern = "Horror|Horreur" }];

        var section = CreateService().GetSection(_user);

        Assert.Equal(2, Assert.Single(section.Genres).MovieCount);
    }

    [Fact]
    public void GenreItems_SeparatesMoviesAndSeries()
    {
        var items = CreateService().GetGenreItems(_user, "science-fiction");

        Assert.NotNull(items);
        Assert.Equal("Science-Fiction", items!.Name);
        Assert.Equal(new[] { "Alien", "The Thing" }, items.Movies.Select(i => i.Name));
        Assert.All(items.Movies, i => Assert.Equal(BaseItemKind.Movie, i.Type));
        Assert.Equal(new[] { "Stranger Things", "The Expanse" }, items.Series.Select(i => i.Name));
        Assert.All(items.Series, i => Assert.Equal(BaseItemKind.Series, i.Type));
        Assert.True(items.IncludeMovies);
        Assert.True(items.IncludeSeries);
    }

    [Theory]
    [InlineData("SCIENCE-FICTION")]
    [InlineData("Science Fiction")]
    public void GenreItems_IdIsCaseAndFormatTolerant(string id)
    {
        Assert.NotNull(CreateService().GetGenreItems(_user, id));
    }

    [Fact]
    public void GenreItems_UnknownGenreReturnsNull()
    {
        Assert.Null(CreateService().GetGenreItems(_user, "does-not-exist"));
    }

    [Fact]
    public void GenreItems_ExcludedTypeIsEmpty()
    {
        _configuration.IncludeMovies = false;

        var items = CreateService().GetGenreItems(_user, "horreur")!;

        Assert.False(items.IncludeMovies);
        Assert.Empty(items.Movies);
        Assert.Single(items.Series);
    }

    [Fact]
    public void ConfiguredGenres_GetUniqueIds()
    {
        _configuration.Genres =
        [
            new GenreDefinition { Name = "Action", Pattern = "Action" },
            new GenreDefinition { Name = "Action", Pattern = "Action & Adventure" },
            new GenreDefinition { Id = "Custom Id", Name = "X", Pattern = "X" },
            new GenreDefinition { Name = "", Pattern = "Thriller;Suspense" },
            new GenreDefinition { Name = "Western" },
            new GenreDefinition { Name = " ", Pattern = " " },
            null!
        ];

        var genres = GenreSectionService.GetConfiguredGenres(_configuration);

        Assert.Equal(new[] { "action", "action-2", "custom-id", "thriller", "western" }, genres.Select(g => g.Id));
        Assert.Equal("Thriller", genres[3].Name);
        Assert.Equal("Western", genres[4].Pattern);
    }

    [Fact]
    public void LibraryGenres_AreCachedAndRefreshedWhenTheLibraryChanges()
    {
        var service = CreateService();
        service.GetSection(_user);
        service.GetSection(_user);
        Assert.Equal(1, _library.GenreNamesCalls);

        _library.Add("Unforgiven", BaseItemKind.Movie, "Western");
        _library.RaiseLibraryChanged();

        Assert.Contains(service.GetSection(_user).Genres, g => g.Id == "western");
        Assert.Equal(2, _library.GenreNamesCalls);
    }

    [Fact]
    public void LibraryGenres_CacheExpires()
    {
        var service = CreateService();
        service.GetSection(_user);
        _time.Advance(TimeSpan.FromMinutes(5));
        service.GetSection(_user);
        Assert.Equal(2, _library.GenreNamesCalls);
    }

    [Fact]
    public void Analyze_ReportsMatchesAndUncoveredGenres()
    {
        var analysis = CreateService().Analyze(_user, [new GenreDefinition { Name = "Peur", Pattern = "Horror;Horreur" }], ";");

        var entry = Assert.Single(analysis.Genres);
        Assert.Equal(new[] { "Horreur", "Horror" }, entry.Matched);
        Assert.Contains("Épouvante-horreur", analysis.Unmatched);
        Assert.Contains("Comedy", analysis.Unmatched);
        Assert.DoesNotContain("Horror", analysis.Unmatched);
        Assert.Contains("Horror", analysis.LibraryGenres);
    }
}
