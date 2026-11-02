# Configuration Reference (`mantis.config.json`)

> **Note**: This reference is automatically generated from `packages/core/src/schema/runner.ts`. Do not edit by hand.

The `mantis.config.json` configuration file controls test execution parameters, safety limits, authentication secrets, and path samples for the Mantis Test Engine.

## Root Configuration Schema

| Key | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `$schema` | `string` | `undefined` | JSON Schema URI for configuration validation and editor autocompletion. |
| `allowRemote` | `boolean` | `false` | Permit testing remote, non-loopback base URLs (disables local-only Host Guard). |
| `allowedEffects` | `("read" | "write" | "destructive")[]` | `["read"]` | Permitted mutation effects. unknown is never permitted. destructive also requires --allow-destructive CLI flag. |
| `auth` | `RunnerAuth` | `undefined` | Optional authentication credentials for authenticated test generation. |
| `baseUrl` | `string` (URL) | *(Required)* | Target running API base URL. Must be valid HTTP/HTTPS URL on local loopback unless allowRemote is true. |
| `followRedirects` | `boolean` | `false` | Follow HTTP redirects. When enabled, redirects are strictly constrained to the same host. |
| `limits` | `RunnerLimits` | `{}` | Safety resource limits for request timeouts, concurrency, max response size, and retries. |
| `pathParamSamples` | `Record<string, string | number>` | `{}` | Concrete sample values for dynamic path parameters (e.g. {"id": "1", "slug": "demo"}). Missing samples safely skip the endpoint. |
| `probePaths` | `string[]` | `undefined` | List of probe paths checked at runtime to discover live routes not present in static code (live-route-not-in-code). |
| `public` | string | object[] | `undefined` | Optional public endpoint declarations, provided as endpoint strings or objects with a reason. |
| `skip` | `string[]` | `[]` | List of endpoint IDs (e.g. DELETE /users/:id) or wildcard glob patterns (e.g. /admin/*) to skip during testing. |
| `suppressions` | `object[]` | `undefined` | Optional finding suppressions, matched by rule, endpoint, or fingerprint, with a required reason and optional expiration. |

## `auth` Options (`RunnerAuth`)

| Field | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `header` | `string` | `"Authorization"` | Header name to attach credentials to. |
| `value` | `string` | `undefined` | Static token value (prefer envVar to avoid committing secrets). |
| `envVar` | `string` | `undefined` | Environment variable name holding secret token (read at runtime, redacted from reports). |

## `limits` Options (`RunnerLimits`)

| Field | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `timeoutMs` | `number` | `5000` | Maximum request duration in milliseconds before aborting. |
| `maxResponseBytes` | `number` | `1048576` (1MB) | Maximum response body bytes before truncating stream. |
| `maxRequests` | `number` | `50` | Maximum number of HTTP requests allowed per session. |
| `concurrency` | `number` | `5` | Maximum concurrent in-flight HTTP requests. |
| `retries` | `number` | `0` | Number of automated retries on network errors. |
| `maxConsecutiveFailures` | `number` | `3` | Trip circuit breaker after N consecutive network/connection failures. |

