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

## Framework runtime checks

After building packages, run `node scripts/check-aspnet-export.mjs` with
.NET 8 installed. For Rails, install Action Pack with
`gem install actionpack -v 6.1.7.10` and run
`node scripts/check-rails-export.mjs`. Both checks exercise the real routing
framework, export a catch-all route and import the inventory through the CLI.
The Linux CI job runs both checks. The cross-platform smoke matrix also
runs the ASP.NET check. Windows execution requires a GitHub Actions runner.
