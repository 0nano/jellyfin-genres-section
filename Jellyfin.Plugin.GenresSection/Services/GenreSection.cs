using System.Collections.Generic;

namespace Jellyfin.Plugin.GenresSection.Services;

/// <summary>
/// The home page section as sent to the web client.
/// </summary>
/// <param name="Enabled">Whether the section must be shown.</param>
/// <param name="Title">The section title.</param>
/// <param name="Position">The position of the section among the home sections.</param>
/// <param name="ShowItemCount">Whether the counts are shown on the cards.</param>
/// <param name="Genres">The cards.</param>
public sealed record GenreSection(bool Enabled, string Title, int Position, bool ShowItemCount, IReadOnlyList<GenreCard> Genres);
