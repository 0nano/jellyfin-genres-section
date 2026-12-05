using System;
using System.Linq;
using System.Reflection;
using System.Runtime.Loader;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.GenresSection.Web;

/// <summary>
/// Optional integration with the File Transformation plugin (https://github.com/IAmParadox27/jellyfin-plugin-file-transformation).
/// The plugin cannot be referenced directly (it lives in another assembly load context), it is called by reflection.
/// When it is not installed, <see cref="IndexHtmlInjectionMiddleware"/> injects the script instead.
/// </summary>
public static class FileTransformationIntegration
{
    /// <summary>
    /// The id of the transformation registered in File Transformation.
    /// </summary>
    public const string TransformationId = "9b4d0e8a-53d6-4c4f-9a43-0c9f3d6c1e21";

    /// <summary>
    /// The file name pattern registered in File Transformation (the key shared with the other plugins patching index.html).
    /// </summary>
    public const string FileNamePattern = "index.html";

    private static volatile bool _isRegistered;

    /// <summary>
    /// Gets a value indicating whether the transformation is registered in File Transformation.
    /// </summary>
    public static bool IsRegistered => _isRegistered;

    /// <summary>
    /// Builds the JSON payload sent to File Transformation.
    /// </summary>
    /// <returns>The JSON payload.</returns>
    public static string BuildPayloadJson()
    {
        var callbackType = typeof(ScriptInjector);
        return System.Text.Json.JsonSerializer.Serialize(new
        {
            id = TransformationId,
            // File Transformation runs a single pipeline per file: the one whose key equals the path, otherwise the first
            // key matching it as a regular expression. Other plugins (Home Screen Sections...) register "index.html", so the
            // same key must be used to share their pipeline. As a regular expression it also matches web client chunks
            // such as "session-login-index-html.xxxx.chunk.js": ScriptInjector leaves anything but an HTML document untouched.
            fileNamePattern = FileNamePattern,
            callbackAssembly = callbackType.Assembly.FullName,
            callbackClass = callbackType.FullName,
            callbackMethod = nameof(ScriptInjector.TransformIndexHtml)
        });
    }

    /// <summary>
    /// Finds the File Transformation assembly among the loaded assemblies.
    /// </summary>
    /// <returns>The assembly or null.</returns>
    public static Assembly? FindAssembly()
        => AssemblyLoadContext.All
            .SelectMany(c => c.Assemblies)
            .FirstOrDefault(a => a.GetName().Name?.EndsWith(".FileTransformation", StringComparison.Ordinal) ?? false);

    /// <summary>
    /// Tries to register the transformation of index.html.
    /// </summary>
    /// <param name="logger">The logger.</param>
    /// <returns><c>true</c> when registered.</returns>
    public static bool TryRegister(ILogger logger)
    {
        ArgumentNullException.ThrowIfNull(logger);
        var assembly = FindAssembly();
        if (assembly is null)
        {
            logger.LogInformation("File Transformation plugin not found: the built-in middleware injects the Genres Section script");
            return false;
        }

        return TryRegister(assembly, logger);
    }

    /// <summary>
    /// Tries to register the transformation of index.html in the given File Transformation assembly.
    /// </summary>
    /// <param name="assembly">The File Transformation assembly.</param>
    /// <param name="logger">The logger.</param>
    /// <returns><c>true</c> when registered.</returns>
    public static bool TryRegister(Assembly assembly, ILogger logger)
    {
        ArgumentNullException.ThrowIfNull(assembly);
        try
        {
            var pluginInterface = assembly.GetType("Jellyfin.Plugin.FileTransformation.PluginInterface");
            var register = pluginInterface?.GetMethod("RegisterTransformation", BindingFlags.Public | BindingFlags.Static);
            var parameterType = register?.GetParameters().FirstOrDefault()?.ParameterType;
            if (register is null || parameterType is null)
            {
                logger.LogWarning("File Transformation found but its RegisterTransformation method is missing");
                return false;
            }

            // The parameter is a Newtonsoft JObject from the File Transformation load context:
            // build it with its own static Parse method so that the types always match.
            var parse = parameterType.GetMethod("Parse", BindingFlags.Public | BindingFlags.Static, [typeof(string)]);
            if (parse is null)
            {
                logger.LogWarning("File Transformation found but its payload type {Type} cannot be built", parameterType.FullName);
                return false;
            }

            var payload = parse.Invoke(null, [BuildPayloadJson()]);
            register.Invoke(null, [payload]);
            _isRegistered = true;
            logger.LogInformation("Genres Section script registered in File Transformation");
            return true;
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Registration in File Transformation failed, the built-in middleware is used instead");
            return false;
        }
    }

    /// <summary>
    /// Resets the registration state (tests).
    /// </summary>
    internal static void Reset() => _isRegistered = false;
}
