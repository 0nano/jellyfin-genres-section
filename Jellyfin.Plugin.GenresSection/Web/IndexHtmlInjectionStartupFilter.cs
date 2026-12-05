using System;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;

namespace Jellyfin.Plugin.GenresSection.Web;

/// <summary>
/// Adds <see cref="IndexHtmlInjectionMiddleware"/> at the start of the ASP.NET Core pipeline.
/// </summary>
public sealed class IndexHtmlInjectionStartupFilter : IStartupFilter
{
    /// <inheritdoc />
    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next)
    {
        return app =>
        {
            app.UseMiddleware<IndexHtmlInjectionMiddleware>();
            next(app);
        };
    }
}
