/**
 * Anonymizes path segments and parameter names into deterministic, structural identifiers.
 * e.g. /api/v1/users/:id/posts/:postId -> /seg1/seg2/seg3/:seg4/seg5/:seg6
 */
export class PathAnonymizer {
  private staticSegmentMap = new Map<string, string>();
  private paramSegmentMap = new Map<string, string>();
  private staticCount = 0;
  private paramCount = 0;

  /**
   * Resets mappings (if used per-session or clean instance).
   */
  public reset(): void {
    this.staticSegmentMap.clear();
    this.paramSegmentMap.clear();
    this.staticCount = 0;
    this.paramCount = 0;
  }

  public anonymizePath(routePath: string): string {
    if (!routePath || routePath === '/') return '/';

    const segments = routePath.split('/');
    const anonymized = segments.map((seg) => {
      if (!seg) return '';
      if (seg.startsWith(':')) {
        const paramName = seg.slice(1);
        if (!this.paramSegmentMap.has(paramName)) {
          this.paramCount++;
          this.paramSegmentMap.set(paramName, `:seg${this.paramCount}`);
        }
        return this.paramSegmentMap.get(paramName)!;
      }
      if (seg.startsWith('{') && seg.endsWith('}')) {
        const paramName = seg.slice(1, -1);
        if (!this.paramSegmentMap.has(paramName)) {
          this.paramCount++;
          this.paramSegmentMap.set(paramName, `{seg${this.paramCount}}`);
        }
        return this.paramSegmentMap.get(paramName)!;
      }
      if (!this.staticSegmentMap.has(seg)) {
        this.staticCount++;
        this.staticSegmentMap.set(seg, `seg${this.staticCount}`);
      }
      return this.staticSegmentMap.get(seg)!;
    });

    return anonymized.join('/') || '/';
  }
}

/**
 * Anonymizes arbitrary field names and identifiers into field1, field2, etc.
 */
export class FieldAnonymizer {
  private fieldMap = new Map<string, string>();
  private fieldCount = 0;

  public anonymizeField(fieldName: string): string {
    if (!this.fieldMap.has(fieldName)) {
      this.fieldCount++;
      this.fieldMap.set(fieldName, `field${this.fieldCount}`);
    }
    return this.fieldMap.get(fieldName)!;
  }

  public anonymizeRecord(record: Record<string, unknown>): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(record)) {
      const anonKey = this.anonymizeField(key);
      if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        result[anonKey] = this.anonymizeRecord(value as Record<string, unknown>);
      } else if (Array.isArray(value)) {
        result[anonKey] = value.map((v) =>
          v !== null && typeof v === 'object' ? this.anonymizeRecord(v as Record<string, unknown>) : v
        );
      } else {
        result[anonKey] = value;
      }
    }
    return result;
  }
}

/**
 * Sanitizes a file path so no local user directories, username home paths, or absolute local roots leak.
 * Replaces absolute prefixes with relative repo root identifiers.
 */
export function sanitizeFilePath(filePath: string, rootDir?: string): string {
  if (!filePath) return '';
  let normalized = filePath.replace(/\\/g, '/');

  if (rootDir) {
    const normalizedRoot = rootDir.replace(/\\/g, '/').replace(/\/+$/, '');
    if (normalized.startsWith(normalizedRoot)) {
      normalized = normalized.slice(normalizedRoot.length);
      normalized = normalized.replace(/^\/+/, '');
    }
  }

  // Remove common absolute unix/mac/windows home directory leaks
  normalized = normalized.replace(/^\/Users\/[^/]+\//i, 'workspace/');
  normalized = normalized.replace(/^\/home\/[^/]+\//i, 'workspace/');
  normalized = normalized.replace(/^[A-Za-z]:\/Users\/[^/]+\//i, 'workspace/');

  // If path is still absolute, strip leading root
  if (normalized.startsWith('/')) {
    normalized = normalized.replace(/^\/+/, '');
  }

  return normalized;
}

/**
 * Sanitizes arbitrary text (such as diagnostic messages or error details) to ensure
 * embedded absolute local directory paths and user home paths do not leak.
 */
export function sanitizeEmbeddedPaths(text: string, rootDir?: string): string {
  if (!text) return '';
  let result = text.replace(/\\/g, '/');

  if (rootDir) {
    const normalizedRoot = rootDir.replace(/\\/g, '/').replace(/\/+$/, '');
    if (normalizedRoot) {
      result = result.split(normalizedRoot).join('workspace');
    }
  }

  // Scrub /Users/<username>/, /home/<username>/, and C:/Users/<username>/
  result = result.replace(/\/Users\/[^/\s'":;,]+/gi, 'workspace');
  result = result.replace(/\/home\/[^/\s'":;,]+/gi, 'workspace');
  result = result.replace(/[A-Za-z]:\/Users\/[^/\s'":;,]+/gi, 'workspace');

  return result;
}
