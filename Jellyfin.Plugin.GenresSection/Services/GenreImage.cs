using System;

namespace Jellyfin.Plugin.GenresSection.Services;

/// <summary>
/// The image used as background of a genre card.
/// </summary>
/// <param name="ItemId">The id of the movie/series providing the image.</param>
/// <param name="ItemName">The name of the movie/series providing the image.</param>
/// <param name="ImageType">The image type (Backdrop, Thumb or Primary).</param>
/// <param name="ImageTag">The image cache tag.</param>
public sealed record GenreImage(Guid ItemId, string ItemName, string ImageType, string? ImageTag);
