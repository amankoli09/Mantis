# Installation

Install Mantis in your backend project, then use the commands below from that
project's root. Mantis requires Node.js 20 or newer.

## Install the public alpha

```bash
npm install --save-dev @mantis-dev/mantis@alpha
```

Verify the installation and view the available commands.

```bash
npx --no-install mantis --version
npx --no-install mantis --help
```

## Discover routes

Scan the current backend directory to see the routes Mantis can discover.

```bash
npx --no-install mantis scan .
```

For source locations and parameter details, use the verbose scan.

```bash
npx --no-install mantis scan . --verbose
```

## Preview and run tests

Start your backend in a separate terminal. Replace the example URL with the
address your API actually listens on.

Preview the test plan without sending requests.

```bash
npx --no-install mantis test . --base-url http://127.0.0.1:3000 --dry-run
```

Run the permitted tests after reviewing the plan.

```bash
npx --no-install mantis test . --base-url http://127.0.0.1:3000
```

Tests use read-only effects by default. See the [Safety Model](safety-model.md)
for write permissions and other safeguards.

## Open the terminal UI

Explore discovered endpoints and test results interactively.

```bash
npx --no-install mantis ui . --base-url http://127.0.0.1:3000
```

## Run again and review a session

After changing your backend, repeat the scan and test commands above. To
re-render the latest saved session, run

```bash
npx --no-install mantis report
```

For more options, see the [CLI Reference](cli-reference.md) and
[troubleshooting guide](troubleshooting.md).

For a backend with an OpenAPI specification, see the [OpenAPI workflows](openapi.html) guide.
