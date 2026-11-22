# Go HTTP frameworks engine charter

**Status:** planned; not supported yet. **Language:** Go. **Tier:** not assessed; do not advertise Tier 2. **Installed framework version and oracle:** NOT VERIFIED. These decisions describe implementation targets, not current scanner behavior.

Official references: [net/http ServeMux](https://pkg.go.dev/net/http#ServeMux) · [Gin routing](https://gin-gonic.com/en/docs/routing/) · [chi](https://github.com/go-chi/chi) · [Echo routing](https://echo.labstack.com/docs/routing).

## Routing and evidence catalogue

| Pattern           | Minimal example                              | Intended decision                                                                                                          | Proving fixture                                |
| ----------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Standard library  | `mux.HandleFunc('GET /users/{id}', handler)` | Planned: Parse supported Go 1.22+ method/host/path patterns and verify GET/HEAD behavior and precedence.                   | `stdlib-method, wildcard, host` (planned)      |
| Gin, chi and Echo | `api := router.Group('/api')`                | Planned: Resolve static groups, mounts and registrations with framework-specific rules; dynamic registration is uncertain. | `gin-groups, chi-mount, echo-groups` (planned) |
| Input binding     | `json:"name" binding:"required"`             | Planned: Interpret recognized struct tags as declared evidence, only where binding to the handler is proven.               | `binding, struct-tags` (planned)               |
| Middleware        | `router.Use(auth)`                           | Planned: Track each framework’s actual scope and order; unresolved middleware or closures remain unknown.                  | `middleware-order, sibling-groups` (planned)   |

Every row and fixture above is planned. A claim becomes supported only after a pinned real-framework fixture and oracle demonstrate it. Unresolved, conditional, loop-generated and unsupported declarations must preserve uncertainty or produce a source-located diagnostic; never turn missing evidence into a negative claim.

## Authentication and scope

Use source provenance and the applicable framework-specific rows above. A name, import or registration alone is not proof of authentication. Preserve middleware and guard scope and ordering when established; otherwise report “no auth evidence found” and explain that a proxy or gateway may still protect the route. The scoping rules in this charter are requirements to prove, not observed results.

## Fixture and oracle plan

Create tracked fixtures for every catalogue row, plus negative cases, malformed syntax, dynamic constructs, repeatability and source locations. Use pinned trusted fixture modules: Gin Routes(), Echo Routes(), chi.Walk and recorded standard-library registrations, plus httptest requests for middleware scope.

The oracle runs only our trusted fixtures locally, never user applications. A route mutation must cause comparison failure. Until fixtures are created, their count, version, oracle result and scope evidence are **NOT VERIFIED**. No framework or oracle fixture may enter a published tarball.

## Integration and limits

Implement the adapter in its own package or documented module, with lazy selection; share generic model and runner code only. Use bounded reads and contain parser errors. Apply the shared [engine structure and local gates](./README.md); add a user-facing page only when its status can be stated accurately. Do not ship or label this engine Experimental until the stated local gates and scope-specific oracle are satisfied.
