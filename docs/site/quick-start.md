# Quick Start

Get up and running with Mantis in less than 2 minutes.

Mantis is an evidence-backed static API Model extractor and safety-first runtime test engine designed for Node.js and Express backends.

---

## 1. Installation

For the alpha, install the tarball supplied by the maintainer in your Express project. This avoids downloading an unrelated npm package with the same name:

```bash
npm install --save-dev /absolute/path/to/amankoli09-mantis-0.2.0-alpha.0.tgz
npx --no-install mantis --version
npx --no-install mantis --help
```

---

## 2. Initialize Starter Configuration

In your project root, generate a default `mantis.config.json` file:

```bash
npx --no-install mantis init
```

This creates a starter configuration file with safe defaults:

```json
{
  "baseUrl": "http://127.0.0.1:3000",
  "allowedEffects": ["read"],
  "skip": [],
  "pathParamSamples": { "id": "1", "userId": "1" },
  "limits": {
    "timeoutMs": 5000,
    "maxResponseBytes": 1048576,
    "maxRequests": 50,
    "concurrency": 5,
    "retries": 0
  },
  "allowRemote": false,
  "followRedirects": false
}
```

---

## 3. Step 1: Scan Backend Source Code

Point Mantis at your backend codebase to statically extract an `ApiModel` with discovered routes, parameters, authentication evidence, and mutation effects. Dynamic patterns may be missed or marked uncertain:

```bash
npx --no-install mantis scan .
```

To view verbose provenance locations and inferred types:

```bash
npx --no-install mantis scan . --verbose
```

To export an OpenAPI 3.0 specification:

```bash
npx --no-install mantis scan . --openapi --out openapi.json
```

---

## 4. Step 2: Safe Test Planning (Dry Run)

Generate an execution test plan without sending a single network request:

```bash
npx --no-install mantis test . --dry-run --base-url http://127.0.0.1:3000
```

Notice:
- Safe mode strictly plans tests only for endpoints classified with mutation effect `read`.
- Endpoints with `unknown` effects, `uncertain` confidence, or missing path parameter samples are safely skipped.
- Exactly 0 network requests are executed.

---

## 5. Step 3: Run Contract Tests

Start your target Express application locally (e.g. at `http://127.0.0.1:3000`), then run runtime contract testing:

```bash
npx --no-install mantis test . --base-url http://127.0.0.1:3000
```

To generate an interactive, zero-dependency HTML report:

```bash
npx --no-install mantis test . --base-url http://127.0.0.1:3000 --html --out report.html
```

Or output machine-readable JSON for CI:

```bash
npx --no-install mantis test . --base-url http://127.0.0.1:3000 --json --out report.json
```

---

## 6. Next Steps

- Learn [How Scanning Works](how-scanning-works.html) through static AST analysis.
- Understand the [Safety Model](safety-model.html) and Host Guard defenses.
- Review the [Configuration Reference](configuration.html).
- Compare [Mantis vs Postman](compare.html).
