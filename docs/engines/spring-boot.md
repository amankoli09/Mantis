# Spring Boot engine charter

**Status:** planned; not supported yet. **Language:** Java. **Tier:** not assessed; do not advertise Tier 2. **Installed framework version and oracle:** NOT VERIFIED. These decisions describe implementation targets, not current scanner behavior.

Official references: [Request mapping](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-requestmapping.html) · [Request authorization](https://docs.spring.io/spring-security/reference/servlet/authorization/authorize-http-requests.html).

## Routing and evidence catalogue

| Pattern                  | Minimal example                                      | Intended decision                                                                                                                                                               | Proving fixture                                       |
| ------------------------ | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Controllers and mappings | `@RequestMapping('/users')` + `@GetMapping('/{id}')` | Planned: Combine class and method path/method values and a resolved static context-path; dynamic configuration remains uncertain.                                               | `controller, mappings, context-path` (planned)        |
| Parameters and DTOs      | `@PathVariable String id`, `@RequestBody User body`  | Planned: Extract evidenced inputs, Java records and supported Bean Validation annotations; Lombok-generated members remain unknown unless proven.                               | `params, records, bean-validation, lombok` (planned)  |
| Security matchers        | `requestMatchers('/admin/**').authenticated()`       | Planned: Model applicable filter chain and matcher order only when statically resolvable; do not infer that a matcher or annotation is enforced without configuration evidence. | `filter-chains, matcher-order, annotations` (planned) |
| Dynamic configuration    | `@RequestMapping(path = PREFIX)`                     | Planned: Resolve supported compile-time constants only; unresolved property placeholders and expression-driven paths get diagnostics.                                           | `constants, placeholders, broken-java` (planned)      |

Every row and fixture above is planned. A claim becomes supported only after a pinned real-framework fixture and oracle demonstrate it. Unresolved, conditional, loop-generated and unsupported declarations must preserve uncertainty or produce a source-located diagnostic; never turn missing evidence into a negative claim.

## Authentication and scope

Use source provenance and the applicable framework-specific rows above. A name, import or registration alone is not proof of authentication. Preserve middleware and guard scope and ordering when established; otherwise report “no auth evidence found” and explain that a proxy or gateway may still protect the route. The scoping rules in this charter are requirements to prove, not observed results.

## Fixture and oracle plan

Create tracked fixtures for every catalogue row, plus negative cases, malformed syntax, dynamic constructs, repeatability and source locations. In a pinned Java/Spring fixture project, inspect Spring handler mappings and use MockMvc to test matcher precedence and authorization. Do not run Java tools on a user application during scanning.

The oracle runs only our trusted fixtures locally, never user applications. A route mutation must cause comparison failure. Until fixtures are created, their count, version, oracle result and scope evidence are **NOT VERIFIED**. No framework or oracle fixture may enter a published tarball.

## Integration and limits

Implement the adapter in its own package or documented module, with lazy selection; share generic model and runner code only. Use bounded reads and contain parser errors. Apply the shared [engine structure and local gates](./README.md); add a user-facing page only when its status can be stated accurately. Do not ship or label this engine Experimental until the stated local gates and scope-specific oracle are satisfied.
