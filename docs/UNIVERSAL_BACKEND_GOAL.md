# Mantis goal: API testing across backend stacks

The standalone workflow is available through `--spec`. See
[OpenAPI usage](standalone-openapi.md) and [adapter development](adapter-development.md)
for commands and coverage limits. Platform verification requires the CI matrix
and independent route inventories. The CI workflow defines Windows smoke
checks and pinned Linux inventory checks. A successful run on Windows remains necessary to confirm Windows behavior
for a new release.

## Goal

Make Mantis useful on any backend that exposes a documented HTTP API. A developer
should be able to supply an OpenAPI document and a local service URL, review a
test plan, and run permitted checks regardless of the service's language.

For supported frameworks, add source analysis to show route definitions,
middleware evidence and source locations. Source discovery depends on framework
patterns and cannot be guaranteed for arbitrary code. Services without a usable
specification or a supported adapter need a clear explanation of what is missing.

## Where we are today

- The CLI selects adapters for Express, Fastify, Hono, Koa, NestJS, Next.js,
  FastAPI, Flask, Django, Spring, Go, ASP.NET Core, Laravel and Rails.
- Coverage varies by routing pattern. Dynamic routes and middleware can remain
  uncertain.
- Standalone OpenAPI input is available for scanning, planning, testing and the
  terminal UI. Spec comparison remains a separate source-based workflow.
- Runtime tests require a reachable target. Automatic startup depends on a
  detectable or configured start command.

## Roadmap and verification

The sections below define the milestones and their acceptance criteria.
Runtime route imports cover dynamically registered routes when the framework
can export its route table. See [adapter development](adapter-development.md).
Independent project checks and their scope are recorded in
[route inventory verification](route-inventory-verification.md).
The CI workflow includes Windows, macOS and Linux smoke checks. The [Windows
smoke instructions](route-inventory-verification.md#run-the-windows-smoke-checks-locally)
cover the same checks on a local Windows PC. Rails and ASP.NET runtime exporters have local
routing-framework checks. Binary file uploads and catch-all inventory imports
are covered by automated tests. Independent inventory coverage is scoped as
described in the verification document.

### 1. Build a framework independent OpenAPI input

- Accept local OpenAPI JSON and YAML files as an input to discovery and testing.
- Convert operations, parameters, request bodies, responses and security
  requirements into a validated API model. Record the spec file and line as
  evidence when available. Clearly label operations with no source location.
- Resolve supported local references safely and report unsupported references,
  missing schemas and ambiguous server URLs. Avoid fetching remote references
  by default.
- Allow the CLI and terminal UI to open a spec even when no source adapter
  matches. Require the user to select a local target URL when needed.

### 2. Connect the model to safe testing

- Reuse the existing test planner and runner for spec operations.
- Support explicit credentials and parameter samples without exposing secrets
  in logs or saved reports.
- Preview requests before execution. Keep local targets and read-only effects
  as defaults, with explicit authorization for writes and destructive actions.
- Report skipped operations and missing inputs clearly. A GET can still have
  side effects, so use disposable development data.

### 3. Expand source adapters

- Prioritize ASP.NET Core, Laravel and Rails based on contributor demand.
- Implement detection and scanning through the existing FrameworkAdapter
  interface. Register each adapter with CLI selection.
- Extract routes, mounts, parameters, auth evidence and source locations where
  supported. Mark unresolved patterns as uncertain.
- Include representative fixtures and compare extracted routes against known
  route inventories. Document coverage and limitations for each adapter.

### 4. Make adapter development accessible

- Document the adapter interface, model validation, detection and registration
  steps with a small example.
- Consider an explicit plugin interface after the built in and spec workflows
  are stable. Define how users install and trust third party code.
- Handle multiple services in a repository by letting users select a service
  directory or adapter explicitly.

### 5. Verify portability and usability

- Exercise packaged CLI workflows on macOS, Linux and Windows with supported
  Node.js versions. Check process startup and cleanup on each platform.
- Verify spec-only scans, dry runs and local test runs using services written in
  different languages.
- Measure route coverage against independently labeled projects and publish
  known gaps. Keep onboarding and error messages actionable.

## First milestone

Deliver a spec-only workflow for an unsupported backend with a local OpenAPI
file. A user can load the file, select a loopback URL, inspect a dry run, execute
permitted checks and view a report without installing the backend's language
runtime for static analysis. Running the service still requires its own runtime.

The standalone commands are

```bash
mantis scan --spec ./openapi.yaml
mantis test --spec ./openapi.yaml --base-url http://127.0.0.1:4000 --dry-run
mantis ui --spec ./openapi.yaml --base-url http://127.0.0.1:4000
```

## Success criteria

- A valid local spec can be explored without a matching source adapter.
- Invalid or incomplete specs produce useful diagnostics.
- A dry run sends no HTTP requests.
- Live checks respect target and effect restrictions and redact credentials.
- Reports distinguish spec evidence from source evidence.
- Existing framework workflows continue to work.
