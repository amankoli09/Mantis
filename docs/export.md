# Mantis Export (`mantis export`)

Mantis extracts evidence-backed API maps from backend codebases. Rather than competing with API request clients or creating vendor lock-in, Mantis feeds them directly.

Run Mantis once and get a ready-to-use collection or specification for **Postman**, **Thunder Client**, **VS Code REST Client**, **JetBrains HTTP Client**, or standard **OpenAPI** tooling.

---

## 🎯 Supported Formats

| Format | Option | Compatibility | Highlights |
| :--- | :--- | :--- | :--- |
| **Postman Collection v2.1** | `--format postman` | Postman, Thunder Client, Bruno, Insomnia | Folders from mount prefixes, `{{baseUrl}}`, path params as `:id` variables, disabled placeholder fields, no secrets. |
| **.http Files** | `--format http` | VS Code REST Client, JetBrains HTTP Client | Grouped by prefix, `@baseUrl` and `@authToken` variables at top, source comments, uncertain endpoints disabled. |
| **OpenAPI 3.0** | `--format openapi` | Swagger UI, Redoc, Spectral, Code generators | `{id}` path templates, parameter types when known, `x-mantis-confidence` and `x-mantis-source` extensions, security only where evidence exists. |

---

## 🚀 Usage

```bash
# Export Postman collection to stdout
mantis export ./backend --format postman

# Export Postman collection to a file
mantis export ./backend --format postman --out ./postman_collection.json

# Export .http file for VS Code REST Client
mantis export ./backend --format http --out ./api.http

# Export OpenAPI 3.0 specification
mantis export ./backend --format openapi --out ./openapi.json
```

### Options

| Flag | Description |
| :--- | :--- |
| `[path]` | Path to backend application root directory (default: `.`). |
| `--format <format>` | Required: `postman`, `http`, or `openapi`. |
| `--out <file>` | Path to destination output file (safely validated against directory traversal). |
| `--base-url <url>` | Override default target API base URL (`http://localhost:3000`). |
| `--title <title>` | Override API collection / specification title. |

---

## 📦 Client Import Instructions

### 1. Postman
1. Generate the collection:
   ```bash
   mantis export ./backend --format postman --out ./postman.json
   ```
2. In Postman, click **Import** in the upper left navigation pane.
3. Drag and drop `./postman.json` or choose the file.
4. Your collection will appear with:
   - Folders structured according to mount prefixes (e.g. `/api/users`, `/api/products`).
   - Requests populated with path parameters, query parameters, and inferred request bodies.
   - Collection variables for `{{baseUrl}}` and `{{authToken}}`.

### 2. Thunder Client (VS Code Extension)
1. Generate the collection JSON:
   ```bash
   mantis export ./backend --format postman --out ./thunder-collection.json
   ```
2. Open the **Thunder Client** tab in VS Code.
3. Click **Collections** -> **...** (Menu) -> **Import**.
4. Select **Postman** and choose `./thunder-collection.json`.
5. All folders, endpoints, headers, and body payloads import seamlessly.

### 3. VS Code REST Client & JetBrains HTTP Client
1. Generate the `.http` file:
   ```bash
   mantis export ./backend --format http --out ./requests.http
   ```
2. Open `requests.http` in VS Code (with the *REST Client* extension installed) or in any JetBrains IDE (IntelliJ, WebStorm, PyCharm).
3. Click the **Send Request** code lens directly above any request to execute it.
4. Adjust top-level variables (`@baseUrl`, `@authToken`) as needed.

---

## 🛡️ Uncertainty & Security Guarantees

### Uncertain Endpoints
Static analysis encounters dynamic runtime expressions (e.g., `router.get('/products/' + getSegment())`). Mantis guarantees that uncertain endpoints are **never exported as if confirmed**:
- **Postman**: Visibly prefixed with `[UNCERTAIN]`, annotated with reason and source in descriptions, and listed in the collection header summary.
- **.http**: Request lines are commented out / disabled by default to prevent accidental executions, marked with `# [UNCERTAIN]`, and listed in the header summary.
- **OpenAPI**: Marked with `deprecated: true`, labeled with `[UNCERTAIN]` in summary, tagged with `x-mantis-confidence: "uncertain"` and `x-mantis-confidence-reason`, and documented in `info.description`.

### Zero Secrets & Redaction
- All authentication headers are emitted as disabled placeholder variables (e.g. `Bearer {{authToken}}`).
- No real tokens, secrets, cookies, or environment credentials are ever exported.

### Zero Network Requests
- `mantis export` is 100% static analysis. It parses source files, inspects the AST, and builds the export with zero HTTP requests and zero network socket connections.
