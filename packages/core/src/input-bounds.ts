import { MAX_COLLECTION_SIZE, MAX_INPUT_DEPTH, MAX_INPUT_NODES } from './input-limits.js';

export class InputBoundsError extends Error {}

/** Bound external data before Zod traverses and accumulates validation errors. */
export function assertBoundedInput(input: unknown): void {
  const stack: Array<{ value: unknown; depth: number; leave?: boolean }> = [{ value: input, depth: 0 }];
  const active = new WeakSet<object>();
  let nodes = 0;
  while (stack.length > 0) {
    const { value, depth, leave } = stack.pop()!;
    if (leave) { active.delete(value as object); continue; }
    if (++nodes > MAX_INPUT_NODES) throw new InputBoundsError('Input contains too many values');
    if (depth > MAX_INPUT_DEPTH) throw new InputBoundsError('Input nesting is too deep');
    if (value === null || typeof value !== 'object') continue;
    if (active.has(value)) throw new InputBoundsError('Input contains a cycle');
    active.add(value);
    stack.push({ value, depth, leave: true });
    if ((value instanceof Set || value instanceof Map) && value.size > MAX_COLLECTION_SIZE) {
      throw new InputBoundsError('Input collection is too large');
    }
    const entries = value instanceof Map ? [...value.entries()] : value instanceof Set ? [...value] : Array.isArray(value) ? value : Object.values(value);
    if (entries.length > MAX_COLLECTION_SIZE) throw new InputBoundsError('Input collection is too large');
    for (const item of entries) stack.push({ value: item, depth: depth + 1 });
  }
}
