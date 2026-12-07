using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Xml.Serialization;
using Jellyfin.Plugin.GenresSection.Configuration;
using Jellyfin.Plugin.GenresSection.Matching;
using Xunit;

namespace Jellyfin.Plugin.GenresSection.Tests;

public class ConfigurationTests
{
    // Jellyfin stores the plugin configurations with XmlSerializer (MyXmlSerializer) ...
    private static string ToXml(PluginConfiguration configuration)
    {
        var serializer = new XmlSerializer(typeof(PluginConfiguration));
        using var writer = new StringWriter();
        serializer.Serialize(writer, configuration);
        return writer.ToString();
    }

    private static PluginConfiguration FromXml(string xml)
    {
        var serializer = new XmlSerializer(typeof(PluginConfiguration));
        using var reader = new StringReader(xml);
        return (PluginConfiguration)serializer.Deserialize(reader)!;
    }

    // ... and the web client sends them as JSON (PascalCase, enums as strings).
    private static readonly JsonSerializerOptions _jsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        NumberHandling = JsonNumberHandling.AllowReadingFromString,
        Converters = { new JsonStringEnumConverter() }
    };

    [Fact]
    public void Defaults_ArePrefilled()
    {
        var configuration = new PluginConfiguration();

        Assert.True(configuration.ShowSection);
        Assert.Equal("Genres", configuration.SectionTitle);
        Assert.True(configuration.IncludeMovies);
        Assert.True(configuration.IncludeSeries);
        Assert.Equal(";", configuration.PatternSeparator);
        Assert.True(configuration.Genres.Length >= 10);
        Assert.Contains(configuration.Genres, g => g.Name == "Action");
        Assert.Contains(configuration.Genres, g => g.Name == "Horreur");
        Assert.Contains(configuration.Genres, g => g.Name == "Science-Fiction");
        Assert.All(configuration.Genres, g =>
        {
            Assert.False(string.IsNullOrWhiteSpace(g.Id));
            Assert.False(string.IsNullOrWhiteSpace(g.Name));
            Assert.False(GenrePattern.Parse(g.Pattern).IsEmpty);
            Assert.True(g.Enabled);
        });
        Assert.Equal(configuration.Genres.Length, configuration.Genres.Select(g => g.Id).Distinct().Count());
    }

    [Theory]
    [InlineData("Action", "Action & Adventure")]
    [InlineData("Science-Fiction", "Sci-Fi & Fantasy")]
    [InlineData("Science-Fiction", "Science Fiction")]
    [InlineData("Horreur", "Horror")]
    [InlineData("Horreur", "Épouvante-horreur")]
    [InlineData("Comédie", "Comedy")]
    [InlineData("Guerre", "War & Politics")]
    [InlineData("Animation", "Animation")]
    [InlineData("Policier", "Crime")]
    public void DefaultPatterns_CoverTheCommonMetadataGenres(string card, string metadataGenre)
    {
        var genre = DefaultGenres.Create().Single(g => g.Name == card);
        Assert.True(GenrePattern.Parse(genre.Pattern).Matches(metadataGenre));
    }

    [Fact]
    public void DefaultGenres_ReturnsNewInstances()
    {
        var first = DefaultGenres.Create();
        first[0].Name = "Changed";
        Assert.NotEqual("Changed", DefaultGenres.Create()[0].Name);
    }

    [Fact]
    public void Xml_RoundTripKeepsTheGenresWithoutDuplicatingTheDefaults()
    {
        var configuration = new PluginConfiguration();
        var count = configuration.Genres.Length;

        var loaded = FromXml(ToXml(configuration));

        Assert.Equal(count, loaded.Genres.Length);
        Assert.Equal(configuration.Genres.Select(g => g.Pattern), loaded.Genres.Select(g => g.Pattern));
    }

    [Fact]
    public void Xml_ConfigurationOfThePreviousVersionIsStillLoaded()
    {
        // Saved by a version that still had the "ShowItemCount" setting (removed): the unknown element is ignored.
        const string Xml = """
            <?xml version="1.0" encoding="utf-8"?>
            <PluginConfiguration xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">
              <Genres>
                <GenreDefinition><Id>policier</Id><Name>Policier</Name><Pattern>Crime;Policier</Pattern><Enabled>true</Enabled></GenreDefinition>
              </Genres>
              <ShowSection>true</ShowSection>
              <SectionTitle>Par genre</SectionTitle>
              <ShowItemCount>true</ShowItemCount>
              <SectionPosition>2</SectionPosition>
            </PluginConfiguration>
            """;

        var loaded = FromXml(Xml);

        Assert.Equal("Par genre", loaded.SectionTitle);
        Assert.Equal(2, loaded.SectionPosition);
        var genre = Assert.Single(loaded.Genres);
        Assert.Equal("Policier", genre.Name);
        Assert.DoesNotContain("ShowItemCount", ToXml(loaded), StringComparison.Ordinal);
    }

    [Fact]
    public void Xml_RemovedAndAddedGenresArePersisted()
    {
        var configuration = new PluginConfiguration();
        configuration.Genres = configuration.Genres
            .Where(g => g.Id != "western" && g.Id != "guerre")
            .Append(new GenreDefinition { Id = "kdrama", Name = "K-Drama", Pattern = "K-Drama;Korean Drama", Enabled = false })
            .ToArray();
        configuration.SectionTitle = "Par genre";
        configuration.SectionPosition = 3;
        configuration.BackdropMode = BackdropMode.TopRated;

        var loaded = FromXml(ToXml(configuration));

        Assert.DoesNotContain(loaded.Genres, g => g.Id == "western");
        Assert.DoesNotContain(loaded.Genres, g => g.Id == "guerre");
        var added = Assert.Single(loaded.Genres, g => g.Id == "kdrama");
        Assert.Equal("K-Drama;Korean Drama", added.Pattern);
        Assert.False(added.Enabled);
        Assert.Equal("Par genre", loaded.SectionTitle);
        Assert.Equal(3, loaded.SectionPosition);
        Assert.Equal(BackdropMode.TopRated, loaded.BackdropMode);
    }

    [Fact]
    public void Xml_AnEmptyGenreListStaysEmpty()
    {
        var configuration = new PluginConfiguration { Genres = [] };

        var loaded = FromXml(ToXml(configuration));

        Assert.Empty(loaded.Genres);
    }

    [Fact]
    public void Xml_AnOldConfigurationWithoutGenresGetsTheDefaults()
    {
        const string Xml = "<?xml version=\"1.0\"?><PluginConfiguration xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\" xmlns:xsd=\"http://www.w3.org/2001/XMLSchema\"><SectionTitle>Old</SectionTitle></PluginConfiguration>";

        var loaded = FromXml(Xml);

        Assert.Equal("Old", loaded.SectionTitle);
        Assert.Equal(DefaultGenres.Create().Length, loaded.Genres.Length);
    }

    [Fact]
    public void Json_ConfigurationSentByTheConfigPageIsRead()
    {
        // What configPage.html sends with ApiClient.updatePluginConfiguration.
        const string Json = """
        {
            "ShowSection": true, "SectionTitle": "Genres", "SectionPosition": "2", "IncludeMovies": true, "IncludeSeries": false,
            "HideEmptyGenres": false, "ShowItemCount": true, "BackdropMode": "Latest", "PatternSeparator": "|",
            "Genres": [ { "Id": "", "Name": "Horreur", "Pattern": "Horror|Horreur", "Enabled": true } ]
        }
        """;

        var configuration = JsonSerializer.Deserialize<PluginConfiguration>(Json, _jsonOptions)!;

        Assert.Equal(2, configuration.SectionPosition);
        Assert.False(configuration.IncludeSeries);
        Assert.Equal(BackdropMode.Latest, configuration.BackdropMode);
        var genre = Assert.Single(configuration.Genres);
        Assert.Equal("Horror|Horreur", genre.Pattern);

        // And it survives the XML storage.
        var loaded = FromXml(ToXml(configuration));
        Assert.Single(loaded.Genres);
        Assert.Equal("|", loaded.PatternSeparator);
    }
}
