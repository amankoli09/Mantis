# ADR 0012: TypeScript Parser Selection for Express Adapter

## Status
Accepted

## Context
Phase 1 of Mantis parsed JavaScript ASTs using `@babel/parser` with `sourceType: 'unambiguous'` and `errorRecovery: true`. For Phase 2 (M4-01 through M4-08), Mantis must parse modern TypeScript syntax (`.ts`, `.mts`, `.cts`), interfaces, generics, type aliases, and TS decorators while extracting source locations (`file:line`).

We evaluated three potential parser approaches:
1. **`@babel/parser` with `plugins: ['typescript', 'jsx']`** (existing pipeline).
2. **TypeScript Compiler API (`typescript` / `ts.createSourceFile`)**.
3. **SWC (`@swc/core`)** or **ts-morph**.

## Decision
We retain and configure **`@babel/parser` with the `'typescript'` plugin enabled**:

1. **Architecture & Continuity**: Mantis already relies on `@babel/parser` and `@babel/traverse` across `@mantis/adapter-express`. Enabling TypeScript plugin parsing in `@babel/parser` requires zero new runtime dependencies, ensuring zero bundle bloat and zero breaking changes to existing JavaScript AST traversal logic.
2. **Location Precision**: Babel preserves exact token line, column, and range metadata (`loc.start.line`, `loc.start.column`), which Mantis uses for line-level provenance and diagnostics.
3. **Tolerant Recovery (`errorRecovery: true`)**: Babel's parser can recover from syntax errors without throwing, emitting clean `MT-P001` diagnostics while continuing to extract unaffected routes.
4. **Performance**: Babel parses ASTs in milliseconds without the multi-second typechecking overhead of `ts.createProgram()`.

## Consequences
- Single parser across `.js` and `.ts` files.
- `tsconfig.json` `outDir` is automatically excluded to prevent scanning compiled artifacts.
- Type declaration `.d.ts` files are ignored during file discovery.
