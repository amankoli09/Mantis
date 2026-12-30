import path from 'node:path';

/** Resolve document locations without performing I/O. */
export function resolveSpecLocation(location: string, currentFile: string): string {
  if (!location) return currentFile;
  if (/^https:\/\//i.test(location)) {
    const url = new URL(location);
    if (url.username || url.password || url.search || url.hash) throw new Error('Reference URLs cannot contain credentials, queries or fragments');
    return url.href;
  }
  if (/^https:\/\//i.test(currentFile)) {
    const url = new URL(location, currentFile);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('Invalid remote reference URL');
    return url.href;
  }
  if (/^[a-z][a-z\d+.-]*:/i.test(location) || path.isAbsolute(location)) throw new Error(`Unsupported reference location: ${location}`);
  return path.resolve(path.dirname(currentFile), decodeURIComponent(location));
}
