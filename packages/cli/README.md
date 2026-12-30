![Mantis — API discovery and safe contract testing](https://mantis-navy.vercel.app/mantis-banner.svg)

# Mantis

[![npm version](https://img.shields.io/npm/v/@mantis-dev/mantis.svg)](https://www.npmjs.com/package/@mantis-dev/mantis)
[![npm downloads](https://img.shields.io/npm/dw/@mantis-dev/mantis.svg)](https://www.npmjs.com/package/@mantis-dev/mantis)
[![Node.js >=20](https://img.shields.io/badge/Node.js-%3E%3D20-339933?logo=node.js&logoColor=white)](https://nodejs.org/)

Mantis discovers API routes from source code, previews safety-first contract tests, and links findings to source locations. Explore your API from the terminal or export a model for other tools.

## Quick start

Requires Node.js 20 or newer. Run these commands in your backend project directory.

```bash
npx @mantis-dev/mantis@alpha ui
```

After installing locally, the shortest interactive command is `npx mantis`.
Use the directory containing your backend source and its start script. For a
backend in a subdirectory, pass its path, for example `npx mantis ui ./backend`.
The UI scans your source and opens the route explorer automatically. Use arrow keys
to select routes and Tab to switch detail panels. From home, open **Explore routes and evidence**, or press
`t` on the home screen to run local read-only tests. Mantis attempts to start
the detected development server when tests begin. If startup fails, the UI
shows the command and error when available. Start your API separately and
press `u` on the connection screen to enter its actual local URL.

```bash
npm install --save-dev @mantis-dev/mantis@alpha
npx --no-install mantis scan .
npx --no-install mantis ui .
```

For projects with a custom startup command, set the following in
`mantis.config.json`, adjusting the port and command to match your API.
Only enable automatic startup for projects whose code you trust.

```json
{
  "baseUrl": "http://127.0.0.1:4000",
  "server": {
    "command": "npm run dev",
    "timeoutMs": 30000
  }
}
```

You can also run without adding a dependency.

```bash
npx @mantis-dev/mantis@alpha scan .
```

## Test a local service

Initialize a configuration and review the dry-run plan first.

```bash
npx --no-install mantis init
npx --no-install mantis test . --dry-run --base-url http://127.0.0.1:3000
```

With your development service running on loopback and disposable test data, run

```bash
npx --no-install mantis test . --base-url http://127.0.0.1:3000
```

Static scans do not execute application code. Runtime tests send HTTP requests. A route classified as read-only may still have side effects. Review the plan and use a development environment.

## Useful commands

| Command | Purpose |
| --- | --- |
| `mantis scan .` | Discover routes and inspect diagnostics |
| `mantis ui .` | Explore routes and evidence interactively |
| `mantis audit .` | Review endpoint and middleware authentication evidence |
| `mantis export . --format postman` | Export a Postman collection |
| `mantis check-spec openapi.yaml .` | Compare an OpenAPI specification with source |
| `mantis report` | Re-render a recorded session offline |
| `mantis --help` | List commands and options |

## Frameworks and limitations

Static adapters cover Express, Fastify, Hono, Koa, NestJS, Next.js, FastAPI, Flask, Django, Spring and Go. Coverage varies by framework and routing pattern. Dynamic mounts and runtime-generated routes can remain uncertain. Review diagnostics and source evidence before relying on a complete route inventory.

## Safety

Runtime testing defaults to read-only effects and loopback targets. Mutating and destructive tests require explicit authorization and configuration. Static inference can miss side effects. See the [safety guide](https://github.com/amankoli09/Mantis/blob/main/docs/safety.md).

## Project and feedback

- [Source and documentation](https://github.com/amankoli09/Mantis)
- [Report an issue](https://github.com/amankoli09/Mantis/issues)
- [MIT license](https://github.com/amankoli09/Mantis/blob/main/LICENSE)

The previous `@amankoli09/mantis` package remains available. Install the new scope explicitly to migrate.

## OpenAPI input

```bash
npx mantis scan --spec ./openapi.yaml
npx mantis test --spec ./openapi.yaml --base-url http://127.0.0.1:4000 --dry-run
npx mantis ui --spec ./openapi.yaml --base-url http://127.0.0.1:4000
```
