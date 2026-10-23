# ADR 0010: Plain Markdown-to-HTML Documentation Generator

## Context

GitHub Issue M2-03 requires a small, robust documentation website generated from repository markdown and codebase source-of-truth metadata, preventing documentation drift.

The documentation system must:
1. Fit cleanly into the existing pnpm monorepo structure without coupling or destabilizing the existing Next.js 15 marketing landing page (`frontend`).
2. Build 10 comprehensive pages (Quick Start, How Scanning Works, Safety Model, Configuration, CLI Reference, Findings and Rule Reference, Troubleshooting, FAQ, Known Limitations, and Compare Mantis & Postman).
3. Include 3 generated reference pages extracted from the codebase (CLI options, Zod runner configuration schema, and Diagnostic / Oracle finding rules).
4. Integrate with `pnpm docs:check` and CI for automated verification of commands, link integrity, and generated content freshness.

We evaluated three candidate architectures:
- **Astro Starlight**: Feature-rich documentation framework. However, introducing Astro brings a secondary web framework into the monorepo alongside Next.js 15, introducing versioning conflicts, higher dependency overhead, and complex pnpm workspace boundaries.
- **VitePress**: Fast, Vue-based documentation generator. However, introducing Vue 3 and Vite dependencies into a React 19 / Next.js / TypeScript workspace creates framework fragmentation, duplicate build toolchains, and increased maintenance cost.
- **Plain Markdown-to-HTML Generator**: A deterministic, lightweight static documentation generator authored in standard TypeScript/Node.js.

## Decision

We chose **Plain Markdown-to-HTML**:

1. **Zero External Framework Dependencies**:
   - Implemented as a dedicated, deterministic build script (`scripts/build-docs.js` and `scripts/generate-docs.ts`) in the workspace.
   - Introduces **zero runtime production dependencies** and leverages existing monorepo TypeScript tools (`tsx`, `tsup`).
   - Completely avoids pulling in redundant UI runtimes (Vue, Astro) or conflicting bundler setups.

2. **Decoupled Architecture**:
   - The documentation source resides in `docs/site/` and `docs/` alongside the architecture specifications and generated references.
   - The generator outputs standalone, self-contained HTML/CSS assets into a distributable directory (`docs/dist/`).
   - The existing marketing frontend (`frontend/`) remains untouched architecturally, simply linking to the standalone documentation.

3. **Performance, Accessibility, and Determinism**:
   - Pure static HTML with responsive CSS, dark/light theme awareness, clean typography, accessible semantic tags, and fast client-side navigation.
   - Generates and builds in under 100ms.
   - Provides an in-page, zero-dependency client-side filter/search over page headings and navigation without third-party search dependencies (e.g. Algolia or Pagefind).

4. **CI & Freshness Validation**:
   - Fully testable and deterministic.
   - Integrated into `pnpm docs:check` to ensure generated reference files match committed files with zero drift and all internal documentation links and anchors resolve.

## Consequences

- Ultra-fast, reproducible documentation builds in CI and local development.
- Zero dependency bloat in root `package.json` and zero framework interference with `frontend`.
- Documentation source remains clean, standard GitHub-flavored Markdown readable directly in GitHub or in the generated web site.
