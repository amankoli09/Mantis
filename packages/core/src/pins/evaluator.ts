import type { Endpoint } from '../schema/endpoint.js';
import type { ApiModel } from '../schema/model.js';
import type { ExecutionResult } from '../schema/runner.js';
import type { TestCase } from '../schema/test-engine.js';
import { BUILTIN_ORACLES } from '../oracles/index.js';
import type { RegressionPin, PinReplayResult } from './types.js';

export interface PinSafetyOptions {
  allowWrite?: boolean;
  allowDestructive?: boolean;
}

/**
 * Finds the matching endpoint in an ApiModel for a given RegressionPin.
 */
export function findMatchingEndpoint(pin: RegressionPin, model?: ApiModel): Endpoint | undefined {
  if (!model || !model.endpoints) return undefined;
  return model.endpoints.find(
    (e) =>
      e.id === pin.endpointId ||
      `${e.method.toUpperCase()} ${e.path}` === pin.endpointId.toUpperCase(),
  );
}

/**
 * Checks safety permissions for a pinned endpoint before execution.
 */
export function checkPinSafety(
  endpoint: Endpoint,
  options?: PinSafetyOptions,
): { allowed: boolean; skipReason?: string } {
  if (endpoint.effect === 'unknown') {
    return {
      allowed: false,
      skipReason: `Skipped endpoint "${endpoint.id}" with unknown mutation effect`,
    };
  }

  if (endpoint.confidence === 'uncertain') {
    return {
      allowed: false,
      skipReason: `Skipped endpoint "${endpoint.id}" with uncertain route definition`,
    };
  }

  if (endpoint.effect === 'write' && !options?.allowWrite) {
    return {
      allowed: false,
      skipReason: `Skipped write endpoint "${endpoint.id}" (requires --allow-write)`,
    };
  }

  if (endpoint.effect === 'destructive' && !options?.allowDestructive) {
    return {
      allowed: false,
      skipReason: `Skipped destructive endpoint "${endpoint.id}" (requires --allow-destructive)`,
    };
  }

  return { allowed: true };
}

/**
 * Evaluates whether an execution result satisfies a pin's expected behavior assertion.
 * Returns true if the bug is still present (assertion violated), or false if the bug is fixed.
 */
export function isBugStillPresent(
  pin: RegressionPin,
  endpoint: Endpoint,
  result: ExecutionResult,
): boolean {
  const status = result.response?.status;

  // 1. Check specific expectedBehavior assertions
  if (
    pin.expectedBehavior.assertion === 'status-not-5xx' ||
    pin.expectedBehavior.ruleId === 'no-5xx-on-bad-input'
  ) {
    return (status !== undefined && status >= 500) || result.error !== undefined;
  }

  if (
    pin.expectedBehavior.assertion === 'status-auth-required' ||
    pin.expectedBehavior.ruleId === 'auth-enforced'
  ) {
    // If request was unauthenticated, status MUST be 401 or 403
    return status !== 401 && status !== 403;
  }

  if (
    pin.expectedBehavior.assertion === 'no-stack-trace' ||
    pin.expectedBehavior.ruleId === 'no-stack-trace-leak'
  ) {
    const body = result.response?.body || '';
    const hasStack = /^\s*at\s+[\w$./<>_-]+\s*\([^)]+:\d+:\d+\)/m.test(body);
    return hasStack;
  }

  // 2. Fallback to builtin oracle judge
  const oracle = BUILTIN_ORACLES.find((o) => o.id === pin.expectedBehavior.ruleId);
  if (oracle) {
    const fakeTestCase: TestCase = {
      id: `pin-replay-${pin.fingerprint}`,
      endpointId: endpoint.id,
      generatorId: 'pin-replay',
      description: `Replay pin ${pin.fingerprint}`,
      expectedBehavior: 'should-accept',
      request: {
        endpointId: endpoint.id,
        method: pin.request.method,
        url: `http://127.0.0.1:3000${pin.request.path}`,
        headers: pin.request.headers,
        effect: endpoint.effect,
        body:
          typeof pin.request.body === 'string'
            ? pin.request.body
            : pin.request.body !== undefined && pin.request.body !== null
              ? JSON.stringify(pin.request.body)
              : undefined,
      },
    };
    const findings = oracle.judge(fakeTestCase, result, endpoint);
    return findings.length > 0;
  }

  // Default: if response was >= 500 or error, bug is present
  return (status !== undefined && status >= 500) || result.error !== undefined;
}

/**
 * Evaluates the final PinReplayResult given a pin, optional model, and execution result.
 */
export function evaluatePinReplay(
  pin: RegressionPin,
  model?: ApiModel,
  result?: ExecutionResult,
  safetyOpts?: PinSafetyOptions,
): PinReplayResult {
  const matchedEndpoint = findMatchingEndpoint(pin, model);

  // 1. Endpoint missing or changed shape in current code AST
  if (!matchedEndpoint) {
    return {
      pin,
      state: 'changed',
      message: `Endpoint "${pin.endpointId}" no longer exists or changed shape in current code.`,
      executionResult: result,
    };
  }

  // 2. Safety guard check
  const safety = checkPinSafety(matchedEndpoint, safetyOpts);
  if (!safety.allowed) {
    return {
      pin,
      state: 'skipped',
      message: `Replay skipped: ${safety.skipReason}`,
      skipReason: safety.skipReason,
    };
  }

  // If no execution result provided (e.g. dry-run or error before network)
  if (!result) {
    return {
      pin,
      state: 'skipped',
      message: 'No execution result available for evaluation.',
    };
  }

  // 3. Oracle & expected behavior judgment
  const bugPresent = isBugStillPresent(pin, matchedEndpoint, result);

  if (bugPresent) {
    if (pin.lastKnownState === 'fixed') {
      return {
        pin,
        state: 'regressed',
        message: `Regression detected! Finding previously resolved now re-occurred: ${pin.expectedBehavior.description}`,
        executionResult: result,
      };
    }
    return {
      pin,
      state: 'still-failing',
      message: `Bug still present: ${pin.expectedBehavior.description}`,
      executionResult: result,
    };
  }

  // Bug is no longer present
  return {
    pin,
    state: 'fixed',
    message: `Fix verified: ${pin.expectedBehavior.description} (clean response)`,
    executionResult: result,
  };
}
