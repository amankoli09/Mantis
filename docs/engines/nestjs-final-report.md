# NestJS engine final report

- Completed source-only NestJS route extraction, prefixes, decorated inputs, guard evidence, static module registration, mutation effects, detection, and diagnostics.
- Added class-validator DTO schema extraction, extracting field types, constraints (@Min, @Max, @MinLength, @MaxLength, etc.), and required/optional status.
- Added controller inheritance resolution (`class UsersController extends BaseCrudController`), inheriting parent route handlers and allowing method overrides.
- Added response status code extraction supporting @HttpCode and @ApiResponse with descriptions.
- Added CLI integration wiring: `detectProjectFramework` detects NestJS projects, and `loadProjectAdapter` dynamically imports and instantiates `NestjsAdapter`.
- Added 34 strict fixture checks with scanner-generated goldens, including routes, verbs, constants, dynamic declarations, inputs, guards, module registration, malformed source, and detection.
- Added runtime oracle test (`packages/adapter-nestjs/tests/oracle.test.ts`) with mutation sensitivity checking.
- Validation passed: `pnpm --filter @mantis/adapter-nestjs test`, `typecheck`, `lint`, and `build`; all CLI tests pass.
- Local commits on `engines/nestjs`: `37f2de3`, `6559763`, `e3e18d0`, `fe1089e`, `54d0450`.
