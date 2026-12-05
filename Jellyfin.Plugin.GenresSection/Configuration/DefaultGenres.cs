using System;
using System.Linq;

namespace Jellyfin.Plugin.GenresSection.Configuration;

/// <summary>
/// The genres proposed by default. The patterns cover the English names used by TMDb/TVDb/IMDb, the
/// French translations and the combined TV genres (e.g. "Action &amp; Adventure", "Sci-Fi &amp; Fantasy").
/// </summary>
public static class DefaultGenres
{
    private static readonly (string Id, string Name, string Pattern)[] _defaults =
    [
        ("action", "Action", "Action;Action & Adventure;Action & Aventure;Action et Aventure"),
        ("aventure", "Aventure", "Adventure;Aventure;Action & Adventure;Action & Aventure;Action et Aventure"),
        ("animation", "Animation", "Animation;Anime;Animé;Dessin animé"),
        ("comedie", "Comédie", "Comedy;Comédie;Comedie;Sitcom"),
        ("crime", "Policier", "Crime;Policier;Film policier;Gangster"),
        ("documentaire", "Documentaire", "Documentary;Documentaire;Docu"),
        ("drame", "Drame", "Drama;Drame"),
        ("famille", "Famille", "Family;Familial;Famille;Kids;Enfants;Jeunesse"),
        ("fantastique", "Fantastique", "Fantasy;Fantastique;Sci-Fi & Fantasy;Science-Fiction & Fantastique"),
        ("horreur", "Horreur", "Horror;Horreur;Épouvante;Épouvante-Horreur;Epouvante-Horreur"),
        ("mystere", "Mystère", "Mystery;Mystère;Mystere"),
        ("romance", "Romance", "Romance;Romantique;Romantic"),
        ("science-fiction", "Science-Fiction", "Science Fiction;Science-Fiction;Sci-Fi;SciFi;SF;Sci-Fi & Fantasy;Science-Fiction & Fantastique"),
        ("thriller", "Thriller", "Thriller;Suspense"),
        ("guerre", "Guerre", "War;Guerre;War & Politics;Guerre & Politique"),
        ("western", "Western", "Western")
    ];

    /// <summary>
    /// Creates a new array containing the default genres.
    /// </summary>
    /// <returns>The default genres.</returns>
    public static GenreDefinition[] Create()
        => _defaults.Select(d => new GenreDefinition { Id = d.Id, Name = d.Name, Pattern = d.Pattern, Enabled = true }).ToArray();
}
