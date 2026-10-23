# Architecture Decision Records (ADR) Index

This directory documents the key architectural decisions shaping Mantis's design, schema versioning, static analysis rules, and test runtime.

|                           ADR                            | Title                                                                                                          |  Status  | Date              |
| :------------------------------------------------------: | :------------------------------------------------------------------------------------------------------------- | :------: | :---------------- |
|             [0001](0001-api-model-v1.1.0.md)             | [API Model Schema Version 1.1.0](0001-api-model-v1.1.0.md)                                                     | Accepted | Phase 1 (Step 8a) |
|             [0002](0002-api-model-v1.2.0.md)             | [API Model Schema Version 1.2.0](0002-api-model-v1.2.0.md)                                                     | Accepted | Phase 1 (Step 8b) |
|      [0003](0003-conservative-effect-inference.md)       | [Conservative Handler Effect Inference](0003-conservative-effect-inference.md)                                 | Accepted | Phase 1 (Step 8c) |
|          [0004](0004-filesystem-abstraction.md)          | [FileSystem Abstraction for Express Adapter](0004-filesystem-abstraction.md)                                   | Accepted | Phase 1.5         |
|        [0005](0005-openapi-v3-export-mapping.md)         | [OpenAPI 3.0 Export Mapping from API Model](0005-openapi-v3-export-mapping.md)                                 | Accepted | Phase 1.5         |
| [0006](0006-diagnostic-splitting-and-severity-review.md) | [Diagnostic Splitting (MT-R004) and MT-R003 Severity Review](0006-diagnostic-splitting-and-severity-review.md) | Accepted | Phase 1.5         |
|        [0007](0007-runner-safety-threat-model.md)        | [Runner Safety Threat Model & Host Guard Defenses](0007-runner-safety-threat-model.md)                         | Accepted | Phase 1 (M1-04)   |
|  [0008](0008-oracle-tuning-and-confidence-filtering.md)  | [Response Oracle Tuning & Confidence Filtering](0008-oracle-tuning-and-confidence-filtering.md)                | Accepted | Phase 1 (M1-05)   |
| [0009](0009-single-public-package-distribution.md) | [Single Public Package Distribution (`mantis`) and Monorepo Packaging](0009-single-public-package-distribution.md) | Accepted | Phase 1 (M2-01)   |
| [0010](0010-baseline-fingerprint-and-suppression-design.md) | [Baseline Fingerprints, Deterministic Serialization, and Config Suppressions](0010-baseline-fingerprint-and-suppression-design.md) | Accepted | Phase 1.5 (M3-04) |
| [0011](0011-regression-pins-format.md) | [Regression Pins Format, Lifecycle States, and Deterministic Replay](0011-regression-pins-format.md) | Accepted | Phase 1.5 (M3-09) |
| [0012](0012-plain-markdown-docs-generator.md) | [Plain Markdown-to-HTML Documentation Generator](0012-plain-markdown-docs-generator.md) | Accepted | Phase 1 (M2-03) |
