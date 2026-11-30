# Django engine final report

- Implemented safe static Django/DRF project detection and Python source walking.
- Extracts literal `path`/`re_path` URL routes, converter/regex parameters, method decorators, CBVs and APIViews.
- Resolves simple dotted `include()` prefixes and records mount provenance.
- Infers direct query/body/header reads, direct authentication decorators, and conservative effect evidence.
- Reports structural malformed-Python diagnostics without importing or executing target code.
- Package typecheck and seven source-reviewed strict fixture goldens pass.
- The supplied `django-spec.md` did not exist; `django.md` contained only orchestration instructions.
- Limitations: DRF routers/viewsets, serializers/forms, settings/global permissions, dynamic includes, and alias/call-graph analysis.
- Fixture target not met: 7 reviewed fixtures rather than 30; no filler goldens were added.
- CLI registration was not changed because the request prohibited editing the main folder.
