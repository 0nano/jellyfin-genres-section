using Jellyfin.Data.Enums;
using Jellyfin.Plugin.GenresSection.Configuration;
using Jellyfin.Plugin.GenresSection.Services;
using MediaBrowser.Model.Dto;

namespace Jellyfin.Plugin.GenresSection.Tests;

/// <summary>
/// In-memory library: items with their genres, visible by some users.
/// </summary>
public sealed class FakeGenreLibrary : IGenreLibrary
{
    public sealed record FakeItem(Guid Id, string Name, BaseItemKind Type, string[] Genres, bool HasBackdrop = true, Guid? OnlyVisibleBy = null);

    public List<FakeItem> Items { get; } = new();

    public HashSet<Guid> Users { get; } = new();

    public int GenreNamesCalls { get; private set; }

    public event EventHandler? LibraryChanged;

    public FakeItem Add(string name, BaseItemKind type, params string[] genres)
    {
        var item = new FakeItem(Guid.NewGuid(), name, type, genres);
        Items.Add(item);
        return item;
    }

    public void RaiseLibraryChanged() => LibraryChanged?.Invoke(this, EventArgs.Empty);

    public bool UserExists(Guid userId) => Users.Contains(userId);

    private IEnumerable<FakeItem> Visible(Guid userId)
    {
        if (!Users.Contains(userId))
        {
            throw new ArgumentException("Unknown user");
        }

        return Items.Where(i => i.OnlyVisibleBy is null || i.OnlyVisibleBy == userId);
    }

    // Like the Jellyfin repository: genre names are compared on their "clean" value (case insensitive).
    private static bool HasGenre(FakeItem item, IReadOnlyList<string> genres)
        => item.Genres.Any(g => genres.Contains(g, StringComparer.OrdinalIgnoreCase));

    public IReadOnlyCollection<string> GetGenreNames(Guid userId, IReadOnlyList<BaseItemKind> itemTypes)
    {
        GenreNamesCalls++;
        return Visible(userId).Where(i => itemTypes.Contains(i.Type)).SelectMany(i => i.Genres).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
    }

    public int CountItems(Guid userId, BaseItemKind itemType, IReadOnlyList<string> genres)
        => Visible(userId).Count(i => i.Type == itemType && HasGenre(i, genres));

    public GenreImage? FindImage(Guid userId, IReadOnlyList<BaseItemKind> itemTypes, IReadOnlyList<string> genres, BackdropMode mode)
    {
        var item = Visible(userId).FirstOrDefault(i => itemTypes.Contains(i.Type) && HasGenre(i, genres) && i.HasBackdrop);
        return item is null ? null : new GenreImage(item.Id, item.Name, "Backdrop", "tag-" + item.Name);
    }

    public IReadOnlyList<BaseItemDto> GetItems(Guid userId, BaseItemKind itemType, IReadOnlyList<string> genres)
        => Visible(userId)
            .Where(i => i.Type == itemType && HasGenre(i, genres))
            .OrderBy(i => i.Name, StringComparer.OrdinalIgnoreCase)
            .Select(i => new BaseItemDto { Id = i.Id, Name = i.Name, Type = i.Type, Genres = i.Genres })
            .ToArray();
}
