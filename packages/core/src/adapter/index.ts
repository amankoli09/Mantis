import type { ApiModel } from '../schema/model.js';

/**
 * Common interface that framework-specific adapters (e.g., Express, Fastify, NestJS)
 * must implement to scan codebases and produce an ApiModel.
 */
export interface FrameworkAdapter {
  /**
   * The unique identifier name of the adapter (e.g. 'adapter-express').
   */
  readonly name: string;

  /**
   * Detects whether the target project repository matches this framework.
   * @param projectRoot Absolute or relative path to the root of the project to analyze.
   * @returns Promise resolving to true if the adapter can handle the project.
   */
  detect(projectRoot: string): Promise<boolean>;

  /**
   * Performs static analysis on the project root and extracts the unified ApiModel.
   * @param projectRoot Absolute or relative path to the root of the project to analyze.
   * @returns Promise resolving to the extracted ApiModel.
   */
  scan(projectRoot: string): Promise<ApiModel>;
}

export type AdapterSelection =
  | { status: 'selected'; adapter: FrameworkAdapter }
  | { status: 'not-found' }
  | { status: 'ambiguous'; names: string[] }
  | { status: 'unknown-adapter'; name: string };

/** Select an adapter without silently choosing between multiple matching frameworks. */
export async function selectFrameworkAdapter(
  adapters: readonly FrameworkAdapter[],
  projectRoot: string,
  requestedName?: string,
): Promise<AdapterSelection> {
  const names = adapters.map((adapter) => adapter.name);
  if (new Set(names).size !== names.length) {
    throw new Error('Framework adapter names must be unique');
  }

  if (requestedName !== undefined) {
    const adapter = adapters.find((candidate) => candidate.name === requestedName);
    return adapter ? { status: 'selected', adapter } : { status: 'unknown-adapter', name: requestedName };
  }

  const matches = await Promise.all(adapters.map((adapter) => adapter.detect(projectRoot)));
  const detected = adapters.filter((_, index) => matches[index]);
  if (detected.length === 0) return { status: 'not-found' };
  if (detected.length === 1) return { status: 'selected', adapter: detected[0]! };
  return { status: 'ambiguous', names: detected.map((adapter) => adapter.name).sort() };
}
