// Add this file to the ASP.NET Core application and call
// MantisRouteInventory.Write(app, "routes.json") after mapping endpoints.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.Routing.Patterns;

public static class MantisRouteInventory
{
    public static void Write(IEndpointRouteBuilder builder, string file)
    {
        var rows = new List<object>();
        foreach (var endpoint in builder.DataSources.SelectMany(source => source.Endpoints).OfType<RouteEndpoint>())
        {
            var methods = endpoint.Metadata.GetMetadata<IHttpMethodMetadata>()?.HttpMethods;
            if (methods == null || methods.Count == 0)
            {
                Console.Error.WriteLine($"Skipping route without explicit methods: {endpoint.RoutePattern.RawText}");
                continue;
            }
            var segments = endpoint.RoutePattern.PathSegments.Select(segment =>
                string.Concat(segment.Parts.Select(part => part switch
                {
                    RoutePatternLiteralPart literal => literal.Content,
                    RoutePatternSeparatorPart separator => separator.Content,
                    RoutePatternParameterPart parameter => "{" + (parameter.IsCatchAll ? "*" : "") + parameter.Name + (parameter.IsOptional ? "?" : "") + "}",
                    _ => throw new InvalidOperationException("Unsupported route pattern part")
                })));
            var path = "/" + string.Join("/", segments);
            foreach (var method in methods) rows.Add(new { method, path, name = endpoint.DisplayName });
        }
        File.WriteAllText(file, JsonSerializer.Serialize(rows, new JsonSerializerOptions { WriteIndented = true }));
    }
}
