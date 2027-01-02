# Independent route inventory verification

The inventories in `research/route-inventories` were labeled from public source
files at the recorded commits. They are route declarations, excluding implicit
HEAD handling and runtime-generated framework routes.

| Project | Scope | Expected matches |
| --- | --- | --- |
| eShopOnWeb | `src/PublicApi/` | 8 of 8, no extra routes |
| Laravel | `routes/web.php` | 1 of 1, no extra routes |
| Forem | Selected declarations in `config/routes.rb` | 6 of 6 |

Forem is a selected-route check, not a full route inventory. Its routes include
`draw`, Devise, mounts and runtime constraints. Use the Rails runtime exporter
for the application's expanded route table. The ASP.NET and Laravel scopes are
small and do not establish coverage of all framework conventions.

Check out each repository at the commit recorded in its inventory, build the
Mantis packages, and run the corresponding command.

```bash
node scripts/check-route-inventory.mjs research/route-inventories/eshop.json /path/to/eShopOnWeb
node scripts/check-route-inventory.mjs research/route-inventories/laravel.json /path/to/laravel
node scripts/check-route-inventory.mjs research/route-inventories/forem.json /path/to/forem
```

The checker verifies the checkout commit. It checks for extra routes only
when the inventory marks its scope complete. It does not execute the checked
out application.

The checker reports recall and precision as fractions. Precision is null for
partial inventories or when no routes were detected. CI runs the three pinned
inventories on Linux. These checks measure declarations within the recorded
scope, not live authorization or complete application behavior.

## Express development benchmarks

With the pinned checkouts described in `benchmarks/RESULTS.md` available under
`benchmarks/.clones`, build the packages and run:

```bash
node scripts/measure-express-benchmarks.mjs
```

The script verifies each checkout revision and prints exact-ID matches, missing
and extra routes, precision, recall and uncertain counts. These repositories
have informed extractor development and are not a held-out evaluation.

After adding literal route-table `forEach` mount support, the local scan matched
60 of 61 labeled IDs across five repositories, with 62 detected IDs. The
`node-express-boilerplate` scope matched 14 of 14 and also detected `OPTIONS /*`.
The remaining exact-ID mismatch is `GET *` versus `GET /*` in `node-todo`.
Computed paths, mutable tables and complex callbacks still require a runtime
inventory or an OpenAPI specification.

## Framework runtime checks

After building packages, run `node scripts/check-aspnet-export.mjs` with
.NET 8 installed. For Rails, install Action Pack with
`gem install actionpack -v 6.1.7.10` and run
`node scripts/check-rails-export.mjs`. Both checks exercise the real routing
framework, export a catch-all route and import the inventory through the CLI.
The Linux CI job runs both checks. The cross-platform smoke matrix also
runs the ASP.NET check.

## Run the Windows smoke checks locally

If a hosted runner is unavailable, use PowerShell on a Windows PC with
Git, Node.js 22, pnpm 12.15.0, and the .NET 8 SDK. Check out the exact Mantis
commit to verify and run these commands from the repository root.

```powershell
git rev-parse HEAD
node --version
pnpm.cmd --version
dotnet --version
pnpm.cmd install --frozen-lockfile
pnpm.cmd build:packages
node scripts/universal-smoke.mjs
node scripts/check-aspnet-export.mjs
pnpm.cmd exec vitest run packages/core/tests/media-serialization.test.ts packages/cli/tests/import-routes.test.ts packages/runner/tests/server-manager.test.ts packages/cli/tests/tui-entry.test.ts
```

Each command must exit successfully. Record the commit, Windows version,
and results so the verification can be attributed to the exact build.
The server manager test checks that Mantis can start a local server through
an npm script and shut down the process tree.
