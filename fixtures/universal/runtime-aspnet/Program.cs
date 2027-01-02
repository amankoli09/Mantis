var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();
app.MapGet("/items/{id:int}", (int id) => id);
app.MapPost("/items", () => "created");
app.MapGet("/files/{**path}", (string path) => path);
var api = app.MapGroup("/api").RequireAuthorization();
var tenant = api.MapGroup(prefix: "/tenants/{tenantId:int}");
var items = tenant.MapGroup("/items");
items.MapGet("", (int tenantId) => tenantId);
items.MapGet(pattern: "/{itemId:int}", handler: (int tenantId, int itemId) => new { tenantId, itemId })
    .AllowAnonymous();
app.MapGroup("/v2").MapGroup("").MapPost("/items", () => "created");
const string ApiPath = "/api";
const string OpsPath = ApiPath + ("/ops");
var ops = app.MapGroup(OpsPath);
RegisterHealth(ops);
ops.MapReports();
app.MapGroup("/admin").MapReports();
MantisRouteInventory.Write(app, args[0]);

static void RegisterHealth(RouteGroupBuilder routes)
{
    const string Health = "/health";
    routes.MapGet(Health, () => "ok");
}

static class ReportRoutes
{
    public static void MapReports(this IEndpointRouteBuilder routes)
    {
        routes.MapGroup("/reports").MapGet("", () => "reports");
    }
}
