# Testing a backend with OpenAPI

Mantis can load a local OpenAPI 3.0 or 3.1 JSON or YAML file without detecting a
backend framework. You need Node.js 20 or newer to run Mantis. Start the API
separately before running live tests.

```bash
mantis scan --spec ./openapi.yaml
mantis scan --spec ./openapi.yaml --json
mantis test --spec ./openapi.yaml --base-url http://127.0.0.1:4000 --dry-run
mantis test --spec ./openapi.yaml --base-url http://127.0.0.1:4000
mantis ui --spec ./openapi.yaml --base-url http://127.0.0.1:4000
```

Use the API's actual base URL, including any prefix such as `/api/v1`. Mantis
does not choose a server from the document automatically. The UI asks for a
URL when one is not configured. The dry run does not send HTTP requests.
Spec evidence points to the document and line. It does not establish where
the implementation lives.

## Samples and credentials

Place a `mantis.config.json` next to the spec, or pass `--config` to
`mantis test`. For example

```json
{
  "baseUrl": "http://127.0.0.1:4000",
  "pathParamSamples": { "id": "1" },
  "parameterSamples": { "limit": 10, "X-Tenant": "demo" },
  "auth": { "header": "Authorization", "envVar": "MANTIS_AUTH" },
  "allowedEffects": ["read"]
}
```

Set `MANTIS_AUTH` in your environment to the complete header value, such as
Bearer followed by a token. Use `bodyOverrides` keyed by endpoint ID for
JSON body values. Review the dry run and use a disposable development service.
Mantis classifies operations by HTTP method. Even GET requests may have side
effects. Write and destructive requests require the corresponding CLI flags
and applicable configuration.

Local JSON pointer references can span multiple YAML or JSON files under the
spec directory. Symlinks and paths escaping that directory are rejected.
Recursive schemas retain references at the expansion boundary so scanning
terminates. Complex schema composition and parameter serialization may require
manual samples.

HTTPS references require an explicit origin allowlist. For example, set
`MANTIS_SPEC_ALLOWED_ORIGINS=https://schemas.example.org` before running
Mantis. Separate multiple origins with commas. Redirects, URL credentials,
queries and non-HTTPS remote references are rejected. Only allow origins you
trust. Remote references are limited in size and time.

Request bodies support JSON, JSON-derived media types, URL-encoded forms,
multipart forms, XML, plain text and octet streams. XML supports element names,
attributes, namespaces and wrapped arrays. Multipart and octet-stream requests can use explicit local binary files in valid
baseline tests. Configure files relative to the configuration file, keyed by
endpoint ID and multipart field name. For an octet stream use the field `body`.

```json
{
  "baseUrl": "http://127.0.0.1:4000",
  "allowedEffects": ["read", "write"],
  "binaryFiles": {
    "POST /upload": { "file": { "path": "./fixtures/photo.jpg", "contentType": "image/jpeg" } },
    "POST /blob": { "body": { "path": "./fixtures/data.bin" } }
  }
}
```

Run with `--allow-write` and review the dry run first. Each file is limited
to 1 MiB and the combined files to 4 MiB. Payloads are omitted from reports
and saved sessions. Without a file, generated samples are used. Custom
per-part encodings are unsupported. Unsupported media types produce a scanning error.
