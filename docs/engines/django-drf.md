# Django and Django REST framework engine charter

**Status:** planned; not supported yet. **Language:** Python. **Tier:** not assessed; do not advertise Tier 2. **Installed framework version and oracle:** NOT VERIFIED. These decisions describe implementation targets, not current scanner behavior.

Official references: [URL dispatcher](https://docs.djangoproject.com/en/stable/topics/http/urls/) · [DRF routers](https://www.django-rest-framework.org/api-guide/routers/) · [DRF permissions](https://www.django-rest-framework.org/api-guide/permissions/).

## Routing and evidence catalogue

| Pattern                        | Minimal example                          | Intended decision                                                                                                                         | Proving fixture                                   |
| ------------------------------ | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| URL configuration              | `path('api/', include('app.urls'))`      | Planned: Resolve static urlpatterns and include chains; preserve converters and regex uncertainty.                                        | `path, re-path, nested-include` (planned)         |
| REST framework routers         | `router.register('users', UserViewSet)`  | Planned: Resolve known router/viewset actions and `@action`; dynamic registration remains uncertain.                                      | `viewset, action, router-options` (planned)       |
| Permissions and authentication | `permission_classes = [IsAuthenticated]` | Planned: Resolve view and settings scope only when configurations are statically known; do not confuse authentication with authorization. | `permissions, authentication, settings` (planned) |
| Dynamic URL construction       | `urlpatterns += make_urls()`             | Planned: Emit incomplete-discovery diagnostic; do not execute settings, imports or user code.                                             | `dynamic-urls, broken-python` (planned)           |

Every row and fixture above is planned. A claim becomes supported only after a pinned real-framework fixture and oracle demonstrate it. Unresolved, conditional, loop-generated and unsupported declarations must preserve uncertainty or produce a source-located diagnostic; never turn missing evidence into a negative claim.

## Authentication and scope

Use source provenance and the applicable framework-specific rows above. A name, import or registration alone is not proof of authentication. Preserve middleware and guard scope and ordering when established; otherwise report “no auth evidence found” and explain that a proxy or gateway may still protect the route. The scoping rules in this charter are requirements to prove, not observed results.

## Fixture and oracle plan

Create tracked fixtures for every catalogue row, plus negative cases, malformed syntax, dynamic constructs, repeatability and source locations. Load only pinned trusted Django/DRF fixture projects; walk resolved URL patterns and use the test client for permissions and route actions.

The oracle runs only our trusted fixtures locally, never user applications. A route mutation must cause comparison failure. Until fixtures are created, their count, version, oracle result and scope evidence are **NOT VERIFIED**. No framework or oracle fixture may enter a published tarball.

## Integration and limits

Implement the adapter in its own package or documented module, with lazy selection; share generic model and runner code only. Use bounded reads and contain parser errors. Apply the shared [engine structure and local gates](./README.md); add a user-facing page only when its status can be stated accurately. Do not ship or label this engine Experimental until the stated local gates and scope-specific oracle are satisfied.
