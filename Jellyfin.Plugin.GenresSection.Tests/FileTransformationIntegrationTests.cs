using System.Reflection;
using System.Runtime.Loader;
using Jellyfin.Plugin.GenresSection.Web;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Jellyfin.Plugin.GenresSection.Tests;

/// <summary>
/// Checks the integration with File Transformation using a test double of that plugin, loaded like Jellyfin
/// loads plugins: in its own AssemblyLoadContext, with its own copy of Newtonsoft.Json.
/// </summary>
[Collection(StaticStateCollection.Name)]
public sealed class FileTransformationIntegrationTests : IDisposable
{
    private static readonly Lazy<Assembly> _fakeAssembly = new(LoadFake);

    public FileTransformationIntegrationTests()
    {
        FileTransformationIntegration.Reset();
        Invoke("Clear");
    }

    public void Dispose() => FileTransformationIntegration.Reset();

    private sealed class PluginLoadContext : AssemblyLoadContext
    {
        private readonly AssemblyDependencyResolver _resolver;

        public PluginLoadContext(string mainAssemblyPath)
            : base("FakeFileTransformation", isCollectible: false)
        {
            _resolver = new AssemblyDependencyResolver(mainAssemblyPath);
            Directory = Path.GetDirectoryName(mainAssemblyPath)!;
        }

        private string Directory { get; }

        protected override Assembly? Load(AssemblyName assemblyName)
        {
            var path = Path.Combine(Directory, assemblyName.Name + ".dll");
            return File.Exists(path) ? LoadFromAssemblyPath(path) : null;
        }
    }

    private static Assembly LoadFake()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "FakeFileTransformation", "Jellyfin.Plugin.FileTransformation.dll");
        Assert.True(File.Exists(path), "Fake File Transformation not built: " + path);
        return new PluginLoadContext(path).LoadFromAssemblyPath(path);
    }

    private static object? Invoke(string method, params object?[] args)
        => _fakeAssembly.Value.GetType("Jellyfin.Plugin.FileTransformation.PluginInterface")!.GetMethod(method)!.Invoke(null, args);

    [Fact]
    public void Fake_IsIsolatedInItsOwnLoadContext()
    {
        var context = AssemblyLoadContext.GetLoadContext(_fakeAssembly.Value)!;
        Assert.NotSame(AssemblyLoadContext.Default, context);
        Assert.Contains(context.Assemblies, a => a.GetName().Name == "Newtonsoft.Json");
    }

    [Fact]
    public void FindAssembly_FindsTheLoadedPlugin()
    {
        _ = _fakeAssembly.Value;
        Assert.Same(_fakeAssembly.Value, FileTransformationIntegration.FindAssembly());
    }

    [Fact]
    public void Register_ThenFileTransformationInjectsTheScript()
    {
        Assert.True(FileTransformationIntegration.TryRegister(_fakeAssembly.Value, NullLogger.Instance));
        Assert.True(FileTransformationIntegration.IsRegistered);
        Assert.Equal(1, Invoke("get_RegistrationCount"));

        var html = "<html><head></head><body></body></html>";
        var transformed = (string)Invoke("Apply", "index.html", html)!;

        Assert.Contains(ScriptInjector.Marker, transformed, StringComparison.Ordinal);
        Assert.Contains("../GenresSection/client.js", transformed, StringComparison.Ordinal);

        // Other files are not touched, even those whose name contains "index.html"-like text.
        Assert.Equal("x", Invoke("Apply", "main.jellyfin.bundle.js", "x"));
        const string Chunk = "e.default='<div id=\"loginPage\"></div></head></body>';";
        Assert.Equal(Chunk, Invoke("Apply", "session-login-index-html.748f2ea433c30fd200a8.chunk.js", Chunk));
        Assert.Equal(Chunk, Invoke("Apply", "index.html.map", Chunk));
    }

    [Fact]
    public void Register_TwiceKeepsASingleTransformation()
    {
        FileTransformationIntegration.TryRegister(_fakeAssembly.Value, NullLogger.Instance);
        FileTransformationIntegration.TryRegister(_fakeAssembly.Value, NullLogger.Instance);

        Assert.Equal(1, Invoke("get_RegistrationCount"));
        var transformed = (string)Invoke("Apply", "index.html", "<head></head>")!;
        Assert.Equal(1, CountOccurrences(transformed, "client.js"));
    }

    [Fact]
    public void Payload_HasTheFieldsExpectedByFileTransformation()
    {
        FileTransformationIntegration.TryRegister(_fakeAssembly.Value, NullLogger.Instance);
        var payload = (string)Invoke("get_LastPayload")!;

        Assert.Contains(FileTransformationIntegration.TransformationId, payload, StringComparison.Ordinal);
        Assert.Contains("\"fileNamePattern\": \"index.html\"", payload, StringComparison.Ordinal);
        Assert.Contains(typeof(ScriptInjector).Assembly.FullName!, payload, StringComparison.Ordinal);
        Assert.Contains("\"callbackClass\": \"Jellyfin.Plugin.GenresSection.Web.ScriptInjector\"", payload, StringComparison.Ordinal);
        Assert.Contains("\"callbackMethod\": \"TransformIndexHtml\"", payload, StringComparison.Ordinal);
    }

    [Fact]
    public void Register_WithAnIncompatibleAssemblyFailsGracefully()
    {
        Assert.False(FileTransformationIntegration.TryRegister(typeof(object).Assembly, NullLogger.Instance));
        Assert.False(FileTransformationIntegration.IsRegistered);
    }

    private static int CountOccurrences(string text, string value)
    {
        var count = 0;
        for (var index = text.IndexOf(value, StringComparison.Ordinal); index >= 0; index = text.IndexOf(value, index + 1, StringComparison.Ordinal))
        {
            count++;
        }

        return count;
    }
}
