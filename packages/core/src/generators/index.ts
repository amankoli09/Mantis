import type { GeneratorPlugin } from '../plugins/types.js';
import { validBaselineGenerator } from './valid-baseline.js';
import { emptyBodyGenerator } from './empty-body.js';
import { missingFieldGenerator } from './missing-field.js';
import { wrongTypeGenerator } from './wrong-type.js';
import { boundaryValueGenerator } from './boundary-values.js';
import { authProbeGenerator } from './auth-probe.js';
import { malformedJsonGenerator } from './malformed-json.js';
import { wrongContentTypeGenerator } from './wrong-content-type.js';
import { unsupportedMethodGenerator } from './unsupported-method.js';

export * from './valid-baseline.js';
export * from './empty-body.js';
export * from './missing-field.js';
export * from './wrong-type.js';
export * from './boundary-values.js';
export * from './auth-probe.js';
export * from './malformed-json.js';
export * from './wrong-content-type.js';
export * from './unsupported-method.js';

export const BUILTIN_GENERATORS: GeneratorPlugin[] = [
  validBaselineGenerator,
  emptyBodyGenerator,
  missingFieldGenerator,
  wrongTypeGenerator,
  boundaryValueGenerator,
  authProbeGenerator,
];

export const ROBUSTNESS_PACK_GENERATORS: GeneratorPlugin[] = [
  malformedJsonGenerator,
  wrongContentTypeGenerator,
  unsupportedMethodGenerator,
];

export const ALL_GENERATORS: GeneratorPlugin[] = [
  ...BUILTIN_GENERATORS,
  ...ROBUSTNESS_PACK_GENERATORS,
];
