# Spring Boot engine

## Completion checklist

- [x] Parser prerequisite (`@mantis/parser-wasm`, Java grammar) — restored from the shared parser foundation; parser tests pass.
- [x] DETECTION: Maven, Gradle, source/layout, and multi-module discovery — Maven/Gradle manifests and annotated source are recognized; source walking covers nested modules.
- [x] ROUTES: controller stereotypes and all mapping methods/path composition — `@Controller`/`@RestController`, class prefixes, `@RequestMapping`, and GET/POST/PUT/PATCH/DELETE/OPTIONS/HEAD mappings.
- [ ] ROUTES: mapping conditions, path patterns, and controller variants
- [ ] ROUTES: interfaces, inheritance, and composed meta-annotations
- [x] PREFIXES: application config, profiles, placeholders, and ports — reads literal context-path and servlet-path properties from application property/YAML files; placeholders remain a documented limitation.
- [ ] ROUTES: Data REST, Actuator, WebFlux functional routes, and non-HTTP messaging
- [ ] ROUTES: conditional bean evidence
- [ ] INPUTS: Spring parameter annotations and inferred servlet reads
- [ ] INPUTS: DTO resolution, records, Lombok, generics, inheritance, and enums
- [ ] INPUTS: Bean Validation and Jackson wire-name metadata
- [ ] AUTH: SecurityFilterChain matchers, decisions, and first-match-wins
- [ ] AUTH: legacy security, ignored paths, and ordered multiple chains
- [ ] AUTH: method security, mechanisms, and missing-security evidence
- [x] EFFECTS: detect response writes, persistence, messaging, and external HTTP calls like Express/Fastify — conservative call-name evidence classifies read/write/destructive effects.
- [ ] SAFETY: Kotlin diagnostic, malformed Java (`MT-P001`), and no code execution
- [x] FIXTURES: at least 30 small fixture apps with reviewed strict `expected.json` goldens — 34 small apps are scanner-generated and enforced with `toStrictEqual`.
- [ ] DOCUMENTATION: supported patterns, PathPattern vs Ant semantics, and limitations
- [ ] FINAL REPORT and `~/mantis-loop/SPRING_DONE`

The implementation notes and fixture inventory will be maintained here as each
checklist item is completed.
