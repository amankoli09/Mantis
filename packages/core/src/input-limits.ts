// Configuration and individual pins should remain small; cap each at 1 MiB.
export const CONFIG_FILE_BYTES = 1024 * 1024;
export const PIN_FILE_BYTES = 1024 * 1024;
// Baselines may contain many findings but are smaller than recorded sessions.
export const BASELINE_FILE_BYTES = 10 * 1024 * 1024;
// Large projects can produce substantial models, sessions and reports.
export const SESSION_FILE_BYTES = 100 * 1024 * 1024;
export const REPORT_FILE_BYTES = 100 * 1024 * 1024;
export const MODEL_FILE_BYTES = 100 * 1024 * 1024;
// Bound work and validation errors for each external collection.
export const MAX_COLLECTION_SIZE = 100_000;
// Restrict pathological nesting before recursive validation.
export const MAX_INPUT_DEPTH = 64;
// Bound total traversal and downstream validation work.
export const MAX_INPUT_NODES = 5_000_000;
