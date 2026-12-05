using System.Reflection;
using System.Runtime.Loader;
using System.Text.RegularExpressions;
using Newtonsoft.Json.Linq;

namespace Jellyfin.Plugin.FileTransformation;

/// <summary>
/// Same public surface as the real File Transformation plugin.
/// </summary>
public static class PluginInterface
{
    private static readonly List<JObject> _registrations = new();

    public static int RegistrationCount => _registrations.Count;

    public static string LastPayload => _registrations.Count == 0 ? string.Empty : _registrations[^1].ToString();

    public static void RegisterTransformation(JObject payload)
    {
        // The real plugin replaces a registration with the same id.
        _registrations.RemoveAll(r => r.Value<string>("id") == payload.Value<string>("id"));
        _registrations.Add(payload);
    }

    public static void RemoveTransformation(Guid id)
        => _registrations.RemoveAll(r => r.Value<string>("id") == id.ToString());

    public static void Clear() => _registrations.Clear();

    /// <summary>
    /// Applies the registered transformations to a file, like TransformationHelper.ApplyTransformation does.
    /// </summary>
    public static string Apply(string fileName, string contents)
    {
        foreach (JObject payload in _registrations)
        {
            if (!Regex.IsMatch(fileName, payload.Value<string>("fileNamePattern")!))
            {
                continue;
            }

            string assemblyName = payload.Value<string>("callbackAssembly")!;
            Assembly? assembly = AssemblyLoadContext.All
                .FirstOrDefault(x => x.Assemblies.Select(y => y.FullName).Contains(assemblyName))?
                .Assemblies.FirstOrDefault(x => x.FullName == assemblyName);
            if (assembly == null)
            {
                throw new InvalidOperationException("Assembly not found " + assemblyName);
            }

            Type type = assembly.GetType(payload.Value<string>("callbackClass")!) ?? throw new InvalidOperationException("Type not found");
            MethodInfo method = type.GetMethod(payload.Value<string>("callbackMethod")!) ?? throw new InvalidOperationException("Method not found");
            JObject obj = new JObject { { "contents", contents } };
            object? parameter = obj.ToObject(method.GetParameters()[0].ParameterType);
            contents = (string)method.Invoke(null, new[] { parameter })!;
        }

        return contents;
    }
}
