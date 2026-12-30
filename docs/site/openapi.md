# OpenAPI workflows

Use a local OpenAPI 3.0 or 3.1 document to explore and test an HTTP API
regardless of its implementation language. The backend must be running for
live tests. Static scanning does not start it.

## Install

From your project folder, with Node.js 20 or newer installed

```bash
npm install --save-dev @mantis-dev/mantis@alpha
```

## Scan and preview

```bash
npx --no-install mantis scan --spec ./openapi.yaml
npx --no-install mantis test --spec ./openapi.yaml --base-url http://127.0.0.1:4000 --dry-run
```

Replace the file path and URL with your own. The dry run sends no HTTP requests.

## Explore in the terminal

```bash
npx --no-install mantis ui --spec ./openapi.yaml --base-url http://127.0.0.1:4000
```

Use the arrow keys to select a route, Tab to switch detail panels, and / to
filter. Space marks routes. Press R to run permitted tests and ? for help.

## Run permitted tests

```bash
npx --no-install mantis test --spec ./openapi.yaml --base-url http://127.0.0.1:4000
```

Local targets and read-only effects are the defaults. Even GET requests can
have side effects, so use a disposable development environment. Writes and
destructive operations require explicit permission. Configure path samples and
credentials as described in the [Configuration](configuration.html) reference.

## Reference handling

Local references must stay within the specification directory. Remote HTTPS
references require an explicit origin allowlist. See the
[CLI Reference](cli-reference.html) for options and the
[Safety Model](safety-model.html) for execution safeguards.
