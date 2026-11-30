# Spring Boot Engine Specification & Architecture Charter

## Overview

The Mantis Spring Boot engine (`@mantis/adapter-spring`) is an independent framework adapter providing deep static analysis of Spring Boot (Spring MVC and WebFlux annotated controllers, targeting Spring Boot 3.x / Spring Framework 6.x) Java web applications. It constructs an evidence-carrying API Model without executing, compiling, or evaluating user code at runtime.

- **Package**: `packages/adapter-spring`
- **Parser**: Shared WebAssembly parser (`@mantis/parser-wasm` with `tree-sitter-java.wasm`).
- **Kotlin Scope**: Kotlin (`.kt`) is out of scope unless a Kotlin grammar is added to `@mantis/parser-wasm`; when a Kotlin Spring project is detected, emit a clear diagnostic stating Kotlin is unsupported.

---

## 1. Detection

Spring Boot projects are statically identified through:
- **Maven (`pom.xml`)**: Static XML parsing for `spring-boot-starter-web`, `spring-boot-starter-webflux`, `spring-webmvc`, `<parent>`, and `<modules>` for multi-module builds.
- **Gradle (`build.gradle`, `build.gradle.kts`)**: Conservative static dependency string matching (never runs Gradle or Maven).
- **Source & Layout**: `@SpringBootApplication` classes and `src/main/java` layouts.
- **Multi-module**: Every module in multi-module repositories is discovered and scanned.

---

## 2. Routing Patterns Supported

- **Stereotypes**:
  - `@RestController`
  - `@Controller` with `@ResponseBody` / `@ResponseStatus` (plain `@Controller` returning view names is still a route; record the response kind in notes).
- **Mappings**:
  - Class-level `@RequestMapping("/api")`, `@RequestMapping(value = {"/a", "/b"}, path = ..., method = ..., consumes = ..., produces = ..., params = ..., headers = ...)`.
  - Method-level `@GetMapping`, `@PostMapping`, `@PutMapping`, `@DeleteMapping`, `@PatchMapping`, `@RequestMapping(method = RequestMethod.X)`, `method = {GET, POST}`.
  - Empty method path (`@GetMapping`) inherits the class path.
  - Multiple paths, slash normalization, and class + method path composition.
  - `consumes`, `produces`, `params`, and `headers` conditions recorded in notes (never drop routes).
- **Path Patterns**:
  - `{id}`, `{id:[0-9]+}`, `{*path}`, `*`, `**` (Ant style), `?`.
  - Distinguish Spring `PathPattern` vs `AntPathMatcher` semantics in documentation and matching.
- **Interfaces, Inheritance & Meta-Annotations**:
  - Mapping annotations on interfaces and abstract base controllers apply to implementing controllers across files, packages, and generics.
  - Composed meta-annotations annotated with `@RequestMapping` (e.g. `@Api(...)`) resolved when static.
- **Context, Configuration & Profiles**:
  - `server.servlet.context-path`, `spring.mvc.servlet.path`, `spring.webflux.base-path`, `spring.data.rest.base-path`, and `server.port` read from `application.properties`, `application.yml`/`.yaml`, and profile files (`application-dev.yml`, `application-prod.properties`).
  - Recorded as `resolved` with `file:line` and source profile; `${...}` placeholders resolved from config files or defaults (`${PORT:8080}`), otherwise `uncertain`.
- **Non-Plain Controllers**:
  - Spring Data REST (`@RepositoryRestResource`) and Actuator endpoints recorded as framework routes (`uncertain`/notes), never silently dropped.
  - WebFlux functional endpoints (`RouterFunction` / `RouterFunctions.route().GET("/x", handler).path("/api", ...)`): support common builder forms or mark `uncertain` with a clear reason.
  - `@MessageMapping` (WebSocket/RSocket) noted as non-HTTP.
- **Conditional Beans**:
  - `@Profile`, `@ConditionalOnProperty`, `@ConditionalOnMissingBean`: record condition as a note and mark `uncertain` when dependent on unresolvable runtime values.

---

## 3. Inputs, DTOs, Bean Validation & Jackson

- **Parameter Annotations**:
  - `@PathVariable` (name from annotation or parameter; `required=false`)
  - `@RequestParam(name, required, defaultValue)` (required unless `required=false`, default exists, or `Optional<T>`)
  - `@RequestBody` DTO (including `required=false`)
  - `@RequestHeader`, `@CookieValue`, `@ModelAttribute`, `@RequestPart`, `MultipartFile`, `@MatrixVariable`
  - `HttpServletRequest` reads (`request.getParameter("x")`, `getHeader`): `inferred`
  - `Pageable` (adds `page`, `size`, `sort`)
- **DTO Resolution**:
  - Classes with fields, getters, setters; Lombok (`@Data`, `@Value`, `@Getter`, `@Builder`); Java `record` components; nested and generic DTOs (`Page<Dto>`, `List<Dto>`, `Map<String, X>`); inheritance across files/packages via Java package + import resolution; enums.
  - Unresolvable types from external JARs stay `unknown`, never guessed.
- **Bean Validation (`jakarta.validation` & `javax.validation`)**:
  - `@NotNull`, `@NotBlank`, `@NotEmpty`, `@Size(min, max)`, `@Min`, `@Max`, `@Positive`, `@Email`, `@Pattern`, `@Past`, `@Valid`, `@Validated` (class/parameter) and groups. Validation enforcement recorded only when `@Valid`/`@Validated` is present on the parameter.
- **Jackson**:
  - `@JsonProperty("x")` updates wire name; `@JsonIgnore`, `@JsonIgnoreProperties`, `@JsonAlias`, `@JsonInclude` recorded in notes/filtering.

---

## 4. Auth & Spring Security Scoping

- **`SecurityFilterChain` Beans (First Match Wins)**:
  - Evaluates `http.authorizeHttpRequests(...)` rules **in declaration order** (first matching rule wins):
    - Matchers: Ant-style (`*`, `**`, `?`), method-qualified matchers, `AntPathRequestMatcher`, `MvcRequestMatcher`, `PathPatternRequestMatcher`, `RegexRequestMatcher`.
    - Decisions: `permitAll`, `authenticated`, `hasRole`, `hasAnyRole`, `hasAuthority`, `hasAnyAuthority`, `denyAll`, `anonymous`, `fullyAuthenticated`, `rememberMe`, and `access(...)` (complex expressions marked `uncertain`).
- **Legacy & Ignoring Rules**:
  - `WebSecurityConfigurerAdapter` (`configure(HttpSecurity http)`, `antMatchers`, `mvcMatchers`, `authorizeRequests()`).
  - `web.ignoring().antMatchers(...)` / `WebSecurityCustomizer`: paths bypass filter chain (evidence of no auth for those paths).
- **Multiple Chains**:
  - Multiple `SecurityFilterChain` beans ordered by `@Order` with `securityMatcher(...)` / `http.securityMatcher("/api/**")`; first matching literal chain applies, otherwise `uncertain`.
- **Method Security**:
  - `@PreAuthorize`, `@PostAuthorize`, `@Secured`, `@RolesAllowed`, `@PermitAll` (class and method level).
  - Requires `@EnableMethodSecurity` or `@EnableGlobalMethodSecurity`; without it, annotations are recorded as **not enforced**.
- **Auth Mechanisms & Absence**:
  - `oauth2ResourceServer(jwt())`, `httpBasic()`, `formLogin()`, `addFilterBefore(jwtFilter, UsernamePasswordAuthenticationFilter.class)`, `csrf(...)` notes.
  - No Spring Security dependency: `"no auth evidence found"` + `"A proxy or gateway may still protect it."` (noting absence of Spring Security dependency as evidence).

---

## 5. Planned Fixture Coverage

- Class + method path composition, empty method path, path arrays, `RequestMethod` arrays, `consumes`/`produces` conditions, Ant patterns, regex path variables.
- Interface-declared mappings, abstract base controller, composed meta-annotations.
- `context-path` from `.properties` and `.yml`, profile-specific values, `${PORT:8080}` placeholders, `@Profile`-conditional controller.
- Spring Data REST note, WebFlux annotated controller, `RouterFunction` (supported subset).
- `@RequestParam` required matrix, `Optional` param, `Pageable`, `@RequestBody` DTO with Lombok, `record` DTO, nested & generic DTOs across packages, Bean Validation with `@Valid` vs without, `@JsonProperty` rename.
- Spring Security: `permitAll` then `authenticated` ordering, first-match-wins conflict, method-qualified matcher, `anyRequest().denyAll()`, `web.ignoring()` bypass, legacy `antMatchers`, two chains with `securityMatcher`, `@PreAuthorize` with vs without `@EnableMethodSecurity`, custom JWT filter, `access()` expression (`uncertain`), no Security dependency.
- Safety: Kotlin project (diagnostic), malformed Java (`MT-P001`), canary (non-execution).

---

## 6. Known Limitations (Initial Scope)

- **Kotlin Spring Projects**: Out of scope unless a Kotlin tree-sitter grammar is added to `@mantis/parser-wasm`.
- **External Dependency JARs**: DTOs and classes compiled in external `.jar` files cannot be inspected statically and remain `unknown`.
- **Dynamic SpEL Expressions**: Complex `@PreAuthorize` / `access(...)` SpEL expressions are marked `uncertain`.

---

## 7. Oracle Plan (Deferred)

When the testing oracle is activated (Java 17+ with Maven or Gradle wrapper):
1. Start each fixture app inside a Spring test context and dump `RequestMappingHandlerMapping.getHandlerMethods()` (patterns, methods, handler) as JSON; compare against Mantis output.
2. Prove auth rules using `MockMvc` + `spring-security-test` (asserting 401/403 vs 200 for unauthenticated requests) across all Spring Security fixtures.
3. Skip gracefully with `"SKIPPED: java or build tool not found"` when the JDK or build tool is missing.

---

## 8. Shared Parser Prerequisite (`@mantis/parser-wasm`)

`packages/parser-wasm` already exists on `main` with `tree-sitter-java.wasm` bundled for lazy, runtime-free Java AST parsing (`parseSource('java', ...)`).
