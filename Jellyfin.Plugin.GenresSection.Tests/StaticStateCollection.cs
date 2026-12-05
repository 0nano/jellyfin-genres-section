using Xunit;

namespace Jellyfin.Plugin.GenresSection.Tests;

/// <summary>
/// Tests touching static state (File Transformation registration, middleware switch) must not run in parallel.
/// </summary>
[CollectionDefinition(Name, DisableParallelization = true)]
public sealed class StaticStateCollection
{
    public const string Name = "Static state";
}
