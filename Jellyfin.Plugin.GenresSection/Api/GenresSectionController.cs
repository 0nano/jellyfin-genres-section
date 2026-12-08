using System;
using System.Collections.Generic;
using System.IO;
using System.Net.Mime;
using System.Security.Claims;
using System.Text;
using Jellyfin.Plugin.GenresSection.Configuration;
using Jellyfin.Plugin.GenresSection.Services;
using MediaBrowser.Common.Api;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace Jellyfin.Plugin.GenresSection.Api;

/// <summary>
/// API of the Genres Section plugin.
/// </summary>
[ApiController]
[Route("GenresSection")]
public class GenresSectionController : ControllerBase
{
    /// <summary>
    /// The claim holding the id of the authenticated user (Jellyfin.Api InternalClaimTypes.UserId).
    /// </summary>
    internal const string UserIdClaim = "Jellyfin-UserId";

    /// <summary>
    /// The scripts served as client.js, in order.
    /// </summary>
    internal static readonly string[] ClientScripts = ["genres-section.js", "genre-view.js"];

    /// <summary>
    /// The style sheets served as client.css, in order.
    /// </summary>
    internal static readonly string[] ClientStyles = ["genres-section.css", "genre-view.css"];

    private readonly GenreSectionService _service;

    /// <summary>
    /// Initializes a new instance of the <see cref="GenresSectionController"/> class.
    /// </summary>
    /// <param name="service">The genre section service.</param>
    public GenresSectionController(GenreSectionService service)
    {
        _service = service;
    }

    /// <summary>
    /// Gets the home page section (genre cards) of the current user.
    /// </summary>
    /// <returns>The section.</returns>
    [HttpGet("Section")]
    [Authorize]
    [Produces(MediaTypeNames.Application.Json)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public ActionResult<GenreSection> GetSection()
    {
        var userId = GetUserId(User);
        if (userId is null)
        {
            return Unauthorized();
        }

        return _service.GetSection(userId.Value);
    }

    /// <summary>
    /// Gets the movies and the series of a genre (separately) for the current user.
    /// </summary>
    /// <param name="genreId">The genre id.</param>
    /// <returns>The movies and series.</returns>
    [HttpGet("Genres/{genreId}/Items")]
    [Authorize]
    [Produces(MediaTypeNames.Application.Json)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public ActionResult<GenreItems> GetGenreItems([FromRoute] string genreId)
    {
        var userId = GetUserId(User);
        if (userId is null)
        {
            return Unauthorized();
        }

        var result = _service.GetGenreItems(userId.Value, genreId);
        return result is null ? NotFound() : result;
    }

    /// <summary>
    /// Gets the genres proposed by default (administrators only).
    /// </summary>
    /// <returns>The default genres.</returns>
    [HttpGet("DefaultGenres")]
    [Authorize(Policy = Policies.RequiresElevation)]
    [Produces(MediaTypeNames.Application.Json)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public ActionResult<GenreDefinition[]> GetDefaultGenres() => DefaultGenres.Create();

    /// <summary>
    /// Analyses (possibly unsaved) genre patterns against the genres of the libraries (administrators only).
    /// </summary>
    /// <param name="request">The genres to analyse.</param>
    /// <returns>The analysis.</returns>
    [HttpPost("Analyze")]
    [Authorize(Policy = Policies.RequiresElevation)]
    [Consumes(MediaTypeNames.Application.Json)]
    [Produces(MediaTypeNames.Application.Json)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public ActionResult<GenreAnalysis> Analyze([FromBody] AnalyzeRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);
        var userId = GetUserId(User);
        if (userId is null)
        {
            return Unauthorized();
        }

        return _service.Analyze(userId.Value, request.Genres ?? [], request.Separator);
    }

    /// <summary>
    /// Gets the script added to the web client: the home section and the genre page.
    /// </summary>
    /// <returns>The script.</returns>
    [HttpGet("client.js")]
    [AllowAnonymous]
    [Produces("application/javascript")]
    public ActionResult GetClientScript() => GetResources(ClientScripts, "application/javascript; charset=utf-8");

    /// <summary>
    /// Gets the style sheet added to the web client: the home section and the genre page.
    /// </summary>
    /// <returns>The style sheet.</returns>
    [HttpGet("client.css")]
    [AllowAnonymous]
    [Produces("text/css")]
    public ActionResult GetClientStyle() => GetResources(ClientStyles, "text/css; charset=utf-8");

    /// <summary>
    /// Address of the genre page of the previous versions: redirects to the genre page of the web client.
    /// </summary>
    /// <param name="id">The genre id.</param>
    /// <returns>A redirection.</returns>
    [HttpGet("Genre")]
    [AllowAnonymous]
    [ProducesResponseType(StatusCodes.Status302Found)]
    public ActionResult GetGenrePage([FromQuery] string? id)
    {
        return Redirect(GetGenrePageUrl(id));
    }

    /// <summary>
    /// Gets the address of the genre page of the web client, relative to /GenresSection/Genre.
    /// </summary>
    /// <param name="id">The genre id.</param>
    /// <returns>The relative address.</returns>
    internal static string GetGenrePageUrl(string? id)
        => "../web/#/genressection?genre=" + Uri.EscapeDataString(id ?? string.Empty);

    /// <summary>
    /// Reads the user id from the claims.
    /// </summary>
    /// <param name="user">The authenticated user.</param>
    /// <returns>The user id or null.</returns>
    internal static Guid? GetUserId(ClaimsPrincipal? user)
    {
        var value = user?.FindFirst(UserIdClaim)?.Value;
        return Guid.TryParse(value, out var id) && id != Guid.Empty ? id : null;
    }

    /// <summary>
    /// Reads an embedded web resource.
    /// </summary>
    /// <param name="name">The file name.</param>
    /// <returns>The content or null.</returns>
    internal static string? ReadResource(string name)
    {
        var assembly = typeof(GenresSectionController).Assembly;
        using var stream = assembly.GetManifestResourceStream("Jellyfin.Plugin.GenresSection.Web.Resources." + name);
        if (stream is null)
        {
            return null;
        }

        using var reader = new StreamReader(stream);
        return reader.ReadToEnd();
    }

    /// <summary>
    /// Reads and joins embedded web resources.
    /// </summary>
    /// <param name="names">The file names.</param>
    /// <returns>The joined content or null when a resource is missing.</returns>
    internal static string? ReadResources(IEnumerable<string> names)
    {
        var builder = new StringBuilder();
        foreach (var name in names)
        {
            var content = ReadResource(name);
            if (content is null)
            {
                return null;
            }

            builder.Append(content).Append('\n');
        }

        return builder.ToString();
    }

    private ActionResult GetResources(IEnumerable<string> names, string contentType)
    {
        var content = ReadResources(names);
        if (content is null)
        {
            return NotFound();
        }

        Response.Headers.CacheControl = "no-cache";
        return Content(content, contentType);
    }
}
