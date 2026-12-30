var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();
app.MapGet("/items/{id:int}", (int id) => id);
app.MapPost("/items", () => "created");
app.MapGet("/files/{**path}", (string path) => path);
MantisRouteInventory.Write(app, args[0]);
