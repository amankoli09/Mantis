# NestJS engine charter

**Status:** planned; not supported yet. **Language:** TypeScript. **Tier:** not assessed; do not advertise Tier 2. **Installed framework version and oracle:** NOT VERIFIED. These decisions describe implementation targets, not current scanner behavior.

Official references: [Controllers](https://docs.nestjs.com/controllers) · [Modules](https://docs.nestjs.com/modules) · [Guards](https://docs.nestjs.com/guards).

## Routing and evidence catalogue

| Pattern              | Minimal example                                     | Intended decision                                                                                                                               | Proving fixture                                  |
| -------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Controller routes    | `@Controller('users')` and `@Get(':id')`            | Planned: Combine literal controller and method paths, global prefix, URI versioning and statically resolved RouterModule mounts.                | `controller, modules, prefix, version` (planned) |
| Inputs and DTOs      | `@Param('id') id: string`, `@Body() dto: CreateDto` | Planned: Follow static DTO imports and class-validator decorators as declared evidence; unsupported types remain unknown.                       | `params, dto, validation` (planned)              |
| Guard scope          | `@UseGuards(AuthGuard)`                             | Planned: Resolve method, controller and global guards, and evidence-backed exemptions; do not assume a decorator named Public bypasses a guard. | `guards, global-guard, exemptions` (planned)     |
| Dependency injection | `@Module({ controllers: [UsersController] })`       | Planned: Do not instantiate modules or infer dynamic providers; report unresolved registration.                                                 | `dynamic-module, unresolved-provider` (planned)  |

Every row and fixture above is planned. A claim becomes supported only after a pinned real-framework fixture and oracle demonstrate it. Unresolved, conditional, loop-generated and unsupported declarations must preserve uncertainty or produce a source-located diagnostic; never turn missing evidence into a negative claim.

## Authentication and scope

Use source provenance and the applicable framework-specific rows above. A name, import or registration alone is not proof of authentication. Preserve middleware and guard scope and ordering when established; otherwise report “no auth evidence found” and explain that a proxy or gateway may still protect the route. The scoping rules in this charter are requirements to prove, not observed results.

## Fixture and oracle plan

Create tracked fixtures for every catalogue row, plus negative cases, malformed syntax, dynamic constructs, repeatability and source locations. Instantiate only trusted fixture modules with Nest testing tools, enumerate actual HTTP routes and send requests to validate guard scope. Test Express and Fastify platform choices separately.

The oracle runs only our trusted fixtures locally, never user applications. A route mutation must cause comparison failure. Until fixtures are created, their count, version, oracle result and scope evidence are **NOT VERIFIED**. No framework or oracle fixture may enter a published tarball.

## Integration and limits

Implement the adapter in its own package or documented module, with lazy selection; share generic model and runner code only. Use bounded reads and contain parser errors. Apply the shared [engine structure and local gates](./README.md); add a user-facing page only when its status can be stated accurately. Do not ship or label this engine Experimental until the stated local gates and scope-specific oracle are satisfied.
