# E2-03 design and exact diagnostic proposal

Proposed next issue #95. Implementation is not started by this document.

1. Branch from the reviewed E2-02 implementation, never from the disposable spike.
2. Add tests and tracked JS/TS fixture twins before extraction implementation.
3. Parse only with the repository's existing Babel tooling; never import target code.
4. Resolve actual Fastify instance bindings and reject lookalike object methods.
5. Extract shorthand signatures and static route objects into the existing API Model.
6. Expand literal method arrays, with deterministic source-based unique route IDs.
7. Handle static constants and templates with resolved provenance.
8. Preserve unresolved expressions as uncertain with source reasons instead of guessing paths.
9. Implement default generated HEAD, local/global opt-outs and explicit HEAD order tests.
10. Preserve parameter, wildcard and regex path syntax; uncertain request generation must remain visible.
11. Resolve inline, named and statically imported handler locations.
12. Keep unknown auth, effects and schemas unknown until the respective engine issues.
13. Do not invent plugin prefixes; registration/prefix resolution remains issue #96.
14. For QUERY/TRACE and other unsupported constructs, warn using the proposed MT-F001 diagnostic.
15. Retain the current HTTP method enum; do not silently discard unrepresentable methods.
16. Compare fixture route multisets with the trusted runtime oracle, including HEAD.
17. Test determinism and negative/dynamic cases; leave Express goldens byte-identical.
18. Run build/typecheck/lint/regressions/pack smoke and push for review; no merge/release before Gate A.

## Approval needed before application

The exact proposed change is [fastify-diagnostic-proposal.patch](./fastify-diagnostic-proposal.patch).
It adds one warning code, MT-F001, to the diagnostic enum/registry/parameter map,
and to the two generated API Model diagnostic-code enums. It does not broaden
the HTTP method enum and proposes no config, report or session schema change.
No protected source/schema file has been modified to produce this proposal.

Example warning: `Fastify construct "all" is not fully resolved: QUERY and TRACE
cannot be represented by the current HTTP method enum`.

Why this is separate: existing MT-R003 means a dynamic path and MT-R004 means an
unmounted Express router; neither honestly describes a static Fastify method or
an unsupported plugin construct. After approval, add diagnostic tests and
regenerate schemas to verify the proposed diff before using the new code.
