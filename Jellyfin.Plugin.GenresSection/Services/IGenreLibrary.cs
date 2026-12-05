using System;
using System.Collections.Generic;
using Jellyfin.Data.Enums;
using Jellyfin.Plugin.GenresSection.Configuration;
using MediaBrowser.Model.Dto;

namespace Jellyfin.Plugin.GenresSection.Services;

/// <summary>
/// Access to the media libraries, always from the point of view of a user (library access and parental control are honoured).
/// </summary>
public interface IGenreLibrary
{
    /// <summary>
    /// Raised when the content of the libraries changed.
    /// </summary>
    event EventHandler? LibraryChanged;

    /// <summary>
    /// Gets whether the user exists.
    /// </summary>
    /// <param name="userId">The user id.</param>
    /// <returns><c>true</c> when the user exists.</returns>
    bool UserExists(Guid userId);

    /// <summary>
    /// Gets the names of all the genres read from the metadata of the items of the given types.
    /// </summary>
    /// <param name="userId">The user id.</param>
    /// <param name="itemTypes">The item types (Movie, Series).</param>
    /// <returns>The genre names.</returns>
    IReadOnlyCollection<string> GetGenreNames(Guid userId, IReadOnlyList<BaseItemKind> itemTypes);

    /// <summary>
    /// Counts the items of a type having at least one of the given genres.
    /// </summary>
    /// <param name="userId">The user id.</param>
    /// <param name="itemType">The item type.</param>
    /// <param name="genres">The genre names.</param>
    /// <returns>The number of items.</returns>
    int CountItems(Guid userId, BaseItemKind itemType, IReadOnlyList<string> genres);

    /// <summary>
    /// Picks the item whose image is used as background of a genre card.
    /// </summary>
    /// <param name="userId">The user id.</param>
    /// <param name="itemTypes">The item types.</param>
    /// <param name="genres">The genre names.</param>
    /// <param name="mode">How to choose the item.</param>
    /// <returns>The image or null.</returns>
    GenreImage? FindImage(Guid userId, IReadOnlyList<BaseItemKind> itemTypes, IReadOnlyList<string> genres, BackdropMode mode);

    /// <summary>
    /// Gets the items of a type having at least one of the given genres, sorted by name.
    /// </summary>
    /// <param name="userId">The user id.</param>
    /// <param name="itemType">The item type.</param>
    /// <param name="genres">The genre names.</param>
    /// <returns>The items.</returns>
    IReadOnlyList<BaseItemDto> GetItems(Guid userId, BaseItemKind itemType, IReadOnlyList<string> genres);
}
