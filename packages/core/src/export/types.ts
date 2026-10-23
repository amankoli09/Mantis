import type { Endpoint } from '../schema/endpoint.js';

export type ExportFormat = 'postman' | 'http' | 'openapi';

export interface BaseExportOptions {
  title?: string;
  version?: string;
  description?: string;
  baseUrl?: string;
}

export interface PostmanExportOptions extends BaseExportOptions {
  collectionId?: string;
  authTokenPlaceholder?: string;
}

export interface HttpExportOptions extends BaseExportOptions {
  authTokenPlaceholder?: string;
}

export interface OpenApiExportOptions extends BaseExportOptions {
  servers?: Array<{ url: string; description?: string }>;
}

/**
 * Extracts a logical folder / grouping prefix from an endpoint path.
 * Examples:
 *   /api/admin/metrics       -> /api/admin
 *   /api/products            -> /api/products
 *   /api/products/<dynamic>  -> /api/products
 *   /api/users/:id           -> /api/users
 *   /api/v1/users/:id        -> /api/v1/users
 *   /users/:id               -> /users
 *   /health                  -> /health
 *   /                        -> /
 */
export function getEndpointPrefix(endpoint: Endpoint): string {
  const cleanPath = endpoint.path.replace(/\/+$/, '') || '/';
  if (cleanPath === '/') return '/';

  const segments = cleanPath.split('/').filter(Boolean);
  if (segments.length === 0) return '/';
  if (segments.length === 1) return `/${segments[0]}`;

  if (segments[0] === 'api' || /^v\d+$/i.test(segments[0])) {
    if (segments.length >= 3 && /^v\d+$/i.test(segments[1])) {
      return `/${segments.slice(0, 3).join('/')}`;
    }
    return `/${segments.slice(0, 2).join('/')}`;
  }

  return `/${segments[0]}`;
}
