import type { Endpoint } from '../schema/endpoint.js';
import type { TestCase } from '../schema/test-engine.js';
import type { RunnerConfig } from '../schema/runner.js';

const supported = new Set(['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain', 'application/octet-stream', 'application/xml', 'text/xml']);
function scalar(value: unknown): string {
  return value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
}

type XmlSchema = { xml?: { name?: string; namespace?: string; prefix?: string; attribute?: boolean; wrapped?: boolean }; properties?: Record<string, XmlSchema>; items?: XmlSchema };
function xmlEscape(value: unknown): string {
  return scalar(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
function xmlName(name: string): string {
  if (!/^[A-Za-z_][\w.:-]*$/.test(name)) throw new Error(`Invalid XML element name: ${name}`);
  return name;
}
function xmlValue(name: string, value: unknown, schema: XmlSchema = {}): string {
  const local = xmlName(schema.xml?.name ?? name);
  const prefix = schema.xml?.prefix ? xmlName(schema.xml.prefix) + ':' : '';
  const tag = prefix + local;
  const namespace = schema.xml?.namespace ? ` xmlns${prefix ? ':' + prefix.slice(0, -1) : ''}="${xmlEscape(schema.xml.namespace)}"` : '';
  if (Array.isArray(value)) {
    const items = value.map(item => xmlValue(schema.items?.xml?.name ?? local, item, schema.items)).join('');
    return schema.xml?.wrapped ? `<${tag}${namespace}>${items}</${tag}>` : items;
  }
  let attributes = namespace;
  let content = '';
  if (value && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      const child = schema.properties?.[key];
      if (child?.xml?.attribute) {
        const attr = xmlName(child.xml.name ?? key);
        attributes += ` ${attr}="${xmlEscape(entry)}"`;
      } else content += xmlValue(key, entry, child);
    }
  } else content = xmlEscape(value);
  return `<${tag}${attributes}>${content}</${tag}>`;
}

/** Serialize generated JSON-shaped test values using the declared request media type. */
export function serializeTestBody(endpoint: Endpoint, test: TestCase, config: RunnerConfig): TestCase {
  const media = endpoint.requestBody?.contentType.split(';')[0]?.trim().toLowerCase();
  const samples = config.binarySamples?.[endpoint.id];
  if (samples && test.generatorId === 'valid-baseline') {
    if (media === 'application/octet-stream') {
      if (Object.keys(samples).length !== 1 || !samples.body) throw new Error(`Binary stream samples require a single body field on ${endpoint.id}`);
      return { ...test, request: { ...test.request, body: samples.body.base64, bodyEncoding: 'base64',
        headers: { ...test.request.headers, 'content-type': samples.body.contentType ?? media } } };
    }
    if (media !== 'multipart/form-data') throw new Error(`Binary samples require multipart/form-data or application/octet-stream on ${endpoint.id}`);
  }
  if (!media || !supported.has(media) || test.request.body === undefined) return test;
  if (test.generatorId === 'malformed-json') return { ...test, skip: {
    code: 'explicitly-skipped', endpointId: endpoint.id, message: 'JSON corruption does not apply to this media type',
  } };
  if (test.generatorId === 'wrong-content-type') return {
    ...test, request: { ...test.request, headers: { ...test.request.headers, 'content-type': media === 'text/plain' ? 'application/json' : 'text/plain' } },
  };
  let value: unknown;
  try { value = JSON.parse(test.request.body); } catch { return test; }
  const headers = { ...test.request.headers };
  for (const key of Object.keys(headers)) if (key.toLowerCase() === 'content-type') delete headers[key];
  headers['content-type'] = media;
  const schema = endpoint.requestBody?.schema;
  let body: string;
  if (media === 'application/x-www-form-urlencoded') {
    const form = new URLSearchParams();
    for (const [key, entry] of Object.entries(value && typeof value === 'object' ? value : { value })) {
      for (const item of Array.isArray(entry) ? entry : [entry]) form.append(key, scalar(item));
    }
    body = form.toString();
  } else if (media === 'multipart/form-data') {
    const entries = Object.entries(value && typeof value === 'object' ? value : { value });
    if (samples && test.generatorId === 'valid-baseline') {
      for (const key of Object.keys(samples)) if (!entries.some(([name]) => name === key)) entries.push([key, '']);
      let boundary = 'mantis-form-boundary';
      const binary = Object.values(samples).map(sample => Buffer.from(sample.base64, 'base64'));
      while (entries.some(([key, entry]) => key.includes(boundary) || scalar(entry).includes(boundary)) ||
        binary.some(bytes => bytes.includes(Buffer.from(boundary)))) boundary += 'x';
      const parts: Buffer[] = [];
      for (const [key, entry] of entries) {
        const name = key.replace(/[\r\n"\\]/g, '_');
        const sample = samples[key];
        if (sample) {
          const filename = (sample.filename ?? 'sample.bin').replace(/[\r\n"\\]/g, '_');
          const contentType = sample.contentType ?? 'application/octet-stream';
          if (!/^[\w.+-]+\/[\w.+-]+$/.test(contentType)) throw new Error('Invalid binary content type');
          parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`),
            Buffer.from(sample.base64, 'base64'), Buffer.from('\r\n'));
        } else {
          for (const item of Array.isArray(entry) ? entry : [entry]) {
            parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${scalar(item)}\r\n`));
          }
        }
      }
      parts.push(Buffer.from(`--${boundary}--\r\n`));
      const headers = Object.fromEntries(Object.entries(test.request.headers).filter(([key]) => key.toLowerCase() !== 'content-type'));
      return { ...test, request: { ...test.request, headers: { ...headers, 'content-type': `multipart/form-data; boundary=${boundary}` },
        body: Buffer.concat(parts).toString('base64'), bodyEncoding: 'base64' } };
    }
    let boundary = 'mantis-form-boundary';
    while (entries.some(([key, entry]) => key.includes(boundary) || scalar(entry).includes(boundary))) boundary += 'x';
    const parts: string[] = [];
    for (const [key, entry] of entries) {
      const name = key.replace(/[\r\n"\\]/g, '_');
      for (const item of Array.isArray(entry) ? entry : [entry]) {
        const properties = schema?.properties as Record<string, { format?: string }> | undefined;
        const binary = properties?.[key]?.format === 'binary';
        parts.push(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"${binary ? '; filename="sample.bin"' : ''}\r\n${binary ? 'Content-Type: application/octet-stream\r\n' : ''}\r\n${scalar(item)}\r\n`);
      }
    }
    body = parts.join('') + `--${boundary}--\r\n`;
    headers['content-type'] = `${media}; boundary=${boundary}`;
  } else if (media === 'application/xml' || media === 'text/xml') {
    const xmlSchema = schema as XmlSchema | undefined;
    body = xmlValue('root', value, Array.isArray(value)
      ? { ...xmlSchema, xml: { ...xmlSchema?.xml, wrapped: true }, items: { ...xmlSchema?.items, xml: { name: xmlSchema?.items?.xml?.name ?? 'item', ...xmlSchema?.items?.xml } } }
      : xmlSchema);
  } else body = scalar(value);
  return { ...test, request: { ...test.request, headers, body } };
}
