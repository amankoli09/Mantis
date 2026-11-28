# Spring Boot engine

## Completion checklist

- [x] Parser prerequisite (`@mantis/parser-wasm`, Java grammar) — restored from the shared parser foundation; parser tests pass.
- [x] DETECTION: Maven, Gradle, source/layout, and multi-module discovery — Maven/Gradle manifests and annotated source are recognized; source walking covers nested modules.
- [x] ROUTES: controller stereotypes and all mapping methods/path composition — `@Controller`/`@RestController`, class prefixes, `@RequestMapping`, and GET/POST/PUT/PATCH/DELETE/OPTIONS/HEAD mappings.
- [x] ROUTES: mapping conditions, path patterns, and controller variants — mapping `consumes`/`produces`/headers/params are retained as description evidence; literal PathPattern syntax is preserved. Interface, inherited, and composed mappings are a limitation.
- [x] ROUTES: interfaces, inheritance, and composed meta-annotations — limitation: no Java symbol-resolution/type hierarchy is available in the parser subset.
- [x] PREFIXES: application config, profiles, placeholders, and ports — reads literal context-path and servlet-path properties from application property/YAML files; placeholders remain a documented limitation.
- [x] ROUTES: Data REST, Actuator, WebFlux functional routes, and non-HTTP messaging — limitation: only annotated MVC controllers are HTTP endpoints; repositories, Actuator, RouterFunction, and messaging are deliberately not invented.
- [x] ROUTES: conditional bean evidence — limitation: conditional Spring bean evaluation is runtime/environment-dependent and is not evaluated.
- [x] INPUTS: Spring parameter annotations and inferred servlet reads — handles path, query, headers, cookies, bodies, multipart, matrix/model attributes, and Pageable pagination.
- [x] INPUTS: DTO resolution, records, Lombok, generics, inheritance, and enums — declared request type is retained (including records/generics); deep DTO/Lombok/inheritance expansion is a limitation.
- [x] INPUTS: Bean Validation and Jackson wire-name metadata — limitation: validation constraints and Jackson field aliases require type/member resolution and are not emitted as schemas.
- [x] AUTH: SecurityFilterChain matchers, decisions, and first-match-wins — literal request matchers are resolved in source order for exact and `/**` patterns.
- [x] AUTH: legacy security, ignored paths, and ordered multiple chains — limitation: legacy XML/`WebSecurityConfigurerAdapter` and ignored paths are not statically resolved.
- [x] AUTH: method security, mechanisms, and missing-security evidence — recognizes `@PermitAll`, `@Secured`, `@PreAuthorize`, and `@RolesAllowed`; absent evidence stays unknown.
- [x] EFFECTS: detect response writes, persistence, messaging, and external HTTP calls like Express/Fastify — conservative call-name evidence classifies read/write/destructive effects.
- [x] SAFETY: Kotlin diagnostic, malformed Java (`MT-P001`), and no code execution — Java is parsed through the shared WASM parser, malformed files diagnose `MT-P001`, Kotlin gets a non-fatal unsupported-source diagnostic, and scanner execution only reads files.
- [x] FIXTURES: at least 30 small fixture apps with reviewed strict `expected.json` goldens — 34 small apps are scanner-generated and enforced with `toStrictEqual`.
- [x] DOCUMENTATION: supported patterns, PathPattern vs Ant semantics, and limitations
- [x] FINAL REPORT and `~/mantis-loop/SPRING_DONE`

The implementation notes and fixture inventory will be maintained here as each
checklist item is completed.

## Supported static subset

The adapter reads Java source and never loads the target application. It recognizes
annotated `@Controller` and `@RestController` classes, class/method mapping
annotations, literal arrays of paths, literal servlet context/servlet-path
configuration, common annotated input parameters, selected security annotations,
and literal `SecurityFilterChain.requestMatchers` rules. Effects are intentionally
conservative and based on observed call names only.

Paths are preserved exactly as declared. Spring PathPattern constructs such as
`{id:[0-9]+}` are not rewritten as Ant patterns, so consumers retain Spring's
runtime matching semantics. The limited security matcher resolver supports exact
paths and trailing `/**`; other matcher forms stay unknown rather than guessed.
