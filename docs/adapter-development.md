# Developing source adapters

An adapter implements `FrameworkAdapter` from `@mantis/core` and returns a
validated `ApiModel`. Its `detect` method checks project evidence and its
`scan` method reads source files without executing application code.

```ts
import { validateModel, type FrameworkAdapter } from '@mantis/core';

const adapter: FrameworkAdapter = {
  name: 'example',
  async detect(root) {
    return root.endsWith('example-api');
  },
  async scan(root) {
    const result = validateModel({
      project: { root, framework: 'example', language: 'typescript' },
      endpoints: [],
    });
    if (!result.success) throw new Error('Invalid API model');
    return result.data;
  },
};
```

For a built in adapter, implement discovery and extraction in the adapter
package or in `packages/cli/src/adapters`, register its name and loader in
`packages/cli/src/framework.ts`, and add its label to the terminal UI.
Use literal source locations for resolved routes and diagnostics for dynamic
expressions. Include representative fixtures with expected route inventories.
Third party runtime plugins are not loaded automatically. A future plugin
interface would need explicit installation and a trust model for executable code.

## Selecting a service

Pass the service directory as the positional path. To resolve ambiguity, select
an adapter explicitly.

```bash
mantis scan ./services/inventory --adapter aspnet
mantis test ./services/inventory --adapter aspnet --base-url http://127.0.0.1:4000 --dry-run
mantis ui ./services/inventory --adapter aspnet
```

Available names are `express`, `fastify`, `hono`, `koa`, `nestjs`,
`nextjs`, `fastapi`, `flask`, `django`, `spring`, `go`, `aspnet`,
`laravel` and `rails`.

The ASP.NET adapter handles attribute routes and literal Minimal API mappings.
It combines nested `MapGroup` prefixes, including empty groups and inline
chains. It resolves local `const string` values and string concatenation and
follows unambiguous, same-file registration helpers with a single route-builder
parameter and a `void` block body. This includes local functions and extension
methods. It also records explicit authorization conventions in supported
fluent chains. Runtime values, cross-file helpers, and unsupported method
signatures may require a runtime route inventory. Laravel handles literal
Route calls, group prefixes and resource
routes. Rails handles literal routes, namespaces and resource routes in
`config/routes.rb`. Custom conventions, dynamic registrations, controller
behavior and security policies may require an OpenAPI document or manual
review. Source discovery does not establish runtime authorization.

## Runtime route inventories

For dynamically registered routes, export the application's route table in a
development environment and convert it to an OpenAPI input. The export can
include routes from packages and runtime configuration. Review the output and
configure credentials and allowed effects before testing.

Laravel provides a JSON route list.

```bash
php artisan route:list --json > routes.json
mantis import-routes routes.json --format laravel --out routes.openapi.json
```

For Rails, run the included exporter in the application environment.

```bash
bin/rails runner /path/to/mantis/scripts/export-rails-routes.rb > routes.json
mantis import-routes routes.json --format generic --out routes.openapi.json
```

For ASP.NET Core, add `scripts/MantisRouteInventory.cs` to the application
and call `MantisRouteInventory.Write(app, "routes.json")` after mapping
endpoints. Then import with `--format generic`. This exporter requires an
ASP.NET Core build. The included `node scripts/check-aspnet-export.mjs` check
compiles the exporter and verifies its output through the CLI using .NET 8.

Generic inventories are arrays of objects with `method`, `path` and
optional `name`. Use OpenAPI-style placeholders such as `/items/{id}`.
Optional trailing parameters such as `{id?}` expand into both variants.
Catch-all routes use `{*name}` or `{**name}`. Routes without explicit methods
require manual review.
Inventory imports do not establish authentication, response schemas or
parameter constraints. They do not execute the target application.

```bash
mantis test --spec routes.openapi.json --base-url http://127.0.0.1:4000 --dry-run
```


## Catch-all route parameters

Runtime exports from Rails and ASP.NET Core represent catch-all parameters
as `{*name}`. Import converts them to a path parameter with the
`x-mantis-catch-all` extension and a `:name*` model path. Supply a
`pathParamSamples` value such as `images/logo.png` to test it. Each segment
is URL encoded separately and dot segments are rejected. Source routes that
cannot be resolved statically still require a runtime inventory or OpenAPI spec.

## Terminal route explorer

Run `mantis ui .` from a backend folder or
`mantis ui --spec ./openapi.yaml --base-url http://127.0.0.1:4000`.
After scanning, the explorer opens with the route list and selected route details.
Use ↑/↓ to select routes, Tab or ←/→ to switch between Overview, Request,
Evidence and Results, and / to filter. Space marks routes for a test run.
Press R to run permitted tests, S for the completed summary, J/K to scroll
details, and ? for shortcuts. Esc returns home and q quits. Testing requires
a reachable target and remains read-only by default.
