using System;
using System.Collections.Generic;
using System.Linq;
using Jellyfin.Data.Enums;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Database.Implementations.Enums;
using Jellyfin.Plugin.GenresSection.Configuration;
using MediaBrowser.Controller.Drawing;
using MediaBrowser.Controller.Dto;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Library;
using MediaBrowser.Model.Dto;
using MediaBrowser.Model.Entities;
using MediaBrowser.Model.Querying;

namespace Jellyfin.Plugin.GenresSection.Services;

/// <summary>
/// <see cref="IGenreLibrary"/> implementation based on the Jellyfin library manager.
/// </summary>
public sealed class JellyfinGenreLibrary : IGenreLibrary, IDisposable
{
    private static readonly ImageType[] _imagePreference = [ImageType.Backdrop, ImageType.Thumb, ImageType.Primary];

    private readonly ILibraryManager _libraryManager;
    private readonly IUserManager _userManager;
    private readonly IDtoService _dtoService;
    private readonly IImageProcessor _imageProcessor;

    /// <summary>
    /// Initializes a new instance of the <see cref="JellyfinGenreLibrary"/> class.
    /// </summary>
    /// <param name="libraryManager">The library manager.</param>
    /// <param name="userManager">The user manager.</param>
    /// <param name="dtoService">The DTO service.</param>
    /// <param name="imageProcessor">The image processor.</param>
    public JellyfinGenreLibrary(ILibraryManager libraryManager, IUserManager userManager, IDtoService dtoService, IImageProcessor imageProcessor)
    {
        _libraryManager = libraryManager;
        _userManager = userManager;
        _dtoService = dtoService;
        _imageProcessor = imageProcessor;

        _libraryManager.ItemAdded += OnLibraryItemChanged;
        _libraryManager.ItemUpdated += OnLibraryItemChanged;
        _libraryManager.ItemRemoved += OnLibraryItemChanged;
    }

    /// <inheritdoc />
    public event EventHandler? LibraryChanged;

    /// <inheritdoc />
    public bool UserExists(Guid userId) => _userManager.GetUserById(userId) is not null;

    /// <inheritdoc />
    public IReadOnlyCollection<string> GetGenreNames(Guid userId, IReadOnlyList<BaseItemKind> itemTypes)
    {
        var user = GetUser(userId);
        var query = new InternalItemsQuery(user)
        {
            IncludeItemTypes = itemTypes.ToArray(),
            Recursive = true,
            EnableTotalRecordCount = false,
            DtoOptions = new DtoOptions(false) { EnableImages = false, EnableUserData = false }
        };

        var result = _libraryManager.GetGenres(query);
        return result.Items
            .Select(i => i.Item.Name)
            .Where(n => !string.IsNullOrWhiteSpace(n))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();
    }

    /// <inheritdoc />
    public int CountItems(Guid userId, BaseItemKind itemType, IReadOnlyList<string> genres)
    {
        if (genres.Count == 0)
        {
            return 0;
        }

        var query = CreateItemsQuery(GetUser(userId), [itemType], genres);
        return _libraryManager.GetCount(query);
    }

    /// <inheritdoc />
    public GenreImage? FindImage(Guid userId, IReadOnlyList<BaseItemKind> itemTypes, IReadOnlyList<string> genres, BackdropMode mode)
    {
        if (genres.Count == 0 || itemTypes.Count == 0)
        {
            return null;
        }

        var user = GetUser(userId);
        foreach (var imageType in _imagePreference)
        {
            var query = CreateItemsQuery(user, itemTypes, genres);
            query.ImageTypes = [imageType];
            query.Limit = 1;
            query.EnableTotalRecordCount = false;
            query.OrderBy = mode switch
            {
                BackdropMode.Latest => [(ItemSortBy.DateCreated, SortOrder.Descending)],
                BackdropMode.TopRated => [(ItemSortBy.CommunityRating, SortOrder.Descending), (ItemSortBy.Random, SortOrder.Ascending)],
                _ => [(ItemSortBy.Random, SortOrder.Ascending)]
            };

            var items = _libraryManager.GetItemList(query);
            var item = items.Count > 0 ? items[0] : null;
            var image = item?.GetImageInfo(imageType, 0);
            if (item is not null && image is not null)
            {
                string? tag = null;
                try
                {
                    tag = _imageProcessor.GetImageCacheTag(item, image);
                }
                catch (Exception)
                {
                    // The tag is only an optimisation for the browser cache.
                }

                return new GenreImage(item.Id, item.Name, imageType.ToString(), tag);
            }
        }

        return null;
    }

    /// <inheritdoc />
    public IReadOnlyList<BaseItemDto> GetItems(Guid userId, BaseItemKind itemType, IReadOnlyList<string> genres)
    {
        if (genres.Count == 0)
        {
            return [];
        }

        var user = GetUser(userId);
        var query = CreateItemsQuery(user, [itemType], genres);
        query.OrderBy = [(ItemSortBy.SortName, SortOrder.Ascending)];

        var items = _libraryManager.GetItemList(query);
        var dtoOptions = new DtoOptions(false)
        {
            Fields = [ItemFields.Genres, ItemFields.PrimaryImageAspectRatio, ItemFields.DateCreated],
            EnableImages = true,
            ImageTypeLimit = 1,
            EnableUserData = true,
            ImageTypes = [ImageType.Primary, ImageType.Backdrop, ImageType.Thumb]
        };

        return _dtoService.GetBaseItemDtos(items, dtoOptions, user);
    }

    /// <inheritdoc />
    public void Dispose()
    {
        _libraryManager.ItemAdded -= OnLibraryItemChanged;
        _libraryManager.ItemUpdated -= OnLibraryItemChanged;
        _libraryManager.ItemRemoved -= OnLibraryItemChanged;
    }

    private static InternalItemsQuery CreateItemsQuery(User user, IReadOnlyList<BaseItemKind> itemTypes, IReadOnlyList<string> genres)
        => new InternalItemsQuery(user)
        {
            IncludeItemTypes = itemTypes.ToArray(),
            Genres = genres.ToArray(),
            Recursive = true,
            IsVirtualItem = false,
            DtoOptions = new DtoOptions(false) { EnableImages = true, EnableUserData = false }
        };

    private User GetUser(Guid userId)
        => _userManager.GetUserById(userId) ?? throw new ArgumentException("Unknown user " + userId, nameof(userId));

    private void OnLibraryItemChanged(object? sender, ItemChangeEventArgs e)
    {
        if (e.Item is MediaBrowser.Controller.Entities.Movies.Movie or MediaBrowser.Controller.Entities.TV.Series)
        {
            LibraryChanged?.Invoke(this, EventArgs.Empty);
        }
    }
}
