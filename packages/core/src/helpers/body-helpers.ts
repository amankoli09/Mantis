import type { Endpoint, ParamDefinition } from '../schema/endpoint.js';
import type { RunnerConfig } from '../schema/runner.js';

export type JsonObject = Record<string, unknown>;

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Returns the configured per-endpoint request body override, keyed by endpoint ID.
 */
export function getBodyOverride(endpoint: Endpoint, config: RunnerConfig): JsonObject | undefined {
  const override = config.bodyOverrides?.[endpoint.id];
  return isJsonObject(override) ? override : undefined;
}

/**
 * Resolves the effective body fields for an endpoint.
 *
 * When `requestBody.schema` declares object properties (e.g. NestJS DTOs,
 * Zod schemas or TypeScript interfaces), those properties are authoritative so
 * generators build a correctly-shaped payload even when the adapter did not
 * flatten them into `params` with `in: "body"`. Otherwise existing body params
 * are used.
 */
export function getBodyParams(endpoint: Endpoint): ParamDefinition[] {
  const existing = endpoint.params.filter((p) => p.in === 'body');
  const schema = endpoint.requestBody?.schema;
  const properties = schema && isJsonObject(schema.properties) ? schema.properties : undefined;

  if (!properties || Object.keys(properties).length === 0) {
    return existing;
  }

  const required = Array.isArray(schema?.required)
    ? schema.required.filter((value): value is string => typeof value === 'string')
    : [];
  const existingByName = new Map(existing.map((p) => [p.name, p]));
  const provenance = endpoint.requestBody?.provenance ?? endpoint.provenance;

  return Object.entries(properties).map(([name, rawProp]) => {
    const prop = isJsonObject(rawProp) ? rawProp : {};
    const existingParam = existingByName.get(name);
    const propType = typeof prop.type === 'string' ? prop.type : undefined;
    const type = propType ?? existingParam?.type;
    const paramSchema = Object.keys(prop).length > 0 ? prop : existingParam?.schema;

    return {
      name,
      in: 'body',
      required: required.includes(name) ? true : (existingParam?.required ?? false),
      ...(type !== undefined ? { type } : {}),
      ...(paramSchema !== undefined ? { schema: paramSchema } : {}),
      provenance: existingParam?.provenance ?? provenance,
    };
  });
}

/**
 * Produces a valid sample value for a JSON Schema / parameter definition.
 */
export function getSampleValueFromSchema(
  schema: JsonObject | undefined,
  paramName: string,
  paramType?: string,
): unknown {
  if (schema) {
    // Recursive references are retained at the expansion boundary.
    if (typeof schema.$ref === 'string') return schema.nullable === true ? null : {};
    if (Array.isArray(schema.enum) && schema.enum.length > 0) {
      return schema.enum[0];
    }
    if (schema.format === 'email') return 'user@example.com';
    if (schema.format === 'uuid') return '123e4567-e89b-12d3-a456-426614174000';
    if (schema.format === 'uri' || schema.format === 'url') return 'https://example.com';
    if (schema.format === 'date') return '2024-01-01';
    if (schema.format === 'date-time') return '2024-01-01T00:00:00.000Z';
    if (typeof schema.minimum === 'number') return schema.minimum;
    if (typeof schema.minLength === 'number') return 'test'.padEnd(schema.minLength, 'x');

    const schemaType = typeof schema.type === 'string' ? schema.type : undefined;
    if (schemaType === 'object' || isJsonObject(schema.properties)) {
      const obj: JsonObject = {};
      const props = isJsonObject(schema.properties) ? schema.properties : {};
      for (const [key, prop] of Object.entries(props)) {
        if (isJsonObject(prop)) {
          obj[key] = getSampleValueFromSchema(prop, key, undefined);
        }
      }
      return obj;
    }
    if (schemaType === 'array') {
      return isJsonObject(schema.items)
        ? [getSampleValueFromSchema(schema.items, paramName, undefined)]
        : [];
    }
  }

  const effectiveType = paramType ?? (typeof schema?.type === 'string' ? schema.type : undefined);
  if (effectiveType === 'number' || effectiveType === 'integer') return 42;
  if (effectiveType === 'boolean') return true;
  if (effectiveType === 'array') return [];
  if (effectiveType === 'object') return {};

  const lower = paramName.toLowerCase();
  if (lower.includes('email')) return 'user@example.com';
  if (lower.includes('name')) return 'test-user';
  if (lower.includes('message')) return 'hello world';
  if (lower.includes('id')) return 'id_123';
  return 'test';
}

export function getSampleValueForParam(param: ParamDefinition, config?: RunnerConfig): unknown {
  const sample = config?.parameterSamples?.[param.name];
  if (sample !== undefined) return sample;
  return getSampleValueFromSchema(param.schema, param.name, param.type);
}

/**
 * Builds a valid JSON body object from extracted body fields, then applies any
 * per-endpoint `bodyOverrides` from configuration on top.
 */
export function buildBaselineBody(endpoint: Endpoint, config: RunnerConfig): JsonObject {
  const body: JsonObject = {};
  for (const param of getBodyParams(endpoint)) {
    body[param.name] = getSampleValueForParam(param);
  }
  const override = getBodyOverride(endpoint, config);
  if (override) {
    Object.assign(body, override);
  }
  return body;
}
