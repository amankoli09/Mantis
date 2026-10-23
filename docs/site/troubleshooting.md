# Troubleshooting

Common issues, diagnostic guidance, and resolutions when scanning or testing backends with Mantis.

---

## 1. Scanner Issues

### "Target path does not exist or contains no Express app"
- **Cause**: Mantis could not locate an Express dependency in `package.json` or find Express instantiation in scanned files.
- **Fix**: Ensure you point Mantis at the backend application directory (where `package.json` resides, or the source folder containing `express()`).

### `MT-P001`: Parse Error on modern TypeScript / JSX syntax
- **Cause**: A syntax feature used in the file is not enabled in the default parser config.
- **Fix**: Mantis safely skips the failing file and proceeds scanning other files in the project. Check whether the file is valid JavaScript/TypeScript syntax.

### `MT-R001` / `MT-R002`: Unresolved Import or Router Mount
- **Cause**: The module graph could not resolve a relative path import on disk or an imported identifier is not an Express router.
- **Fix**: Ensure the file exists on disk and that the router is exported directly (e.g. `module.exports = router` or `export default router`).

### `MT-R004`: Unmounted Router
- **Cause**: An Express router is defined with routes (e.g. `const router = express.Router(); router.get('/items', ...)`) but was never mounted to the application via `app.use()`.
- **Fix**: Verify whether the router was intentionally archived or if an `app.use('/prefix', router)` statement was accidentally omitted.

---

## 2. Runner & Host Guard Issues

### Error: "Host Guard violation: target URL is not a local loopback" (Exit code 2)
- **Cause**: `baseUrl` points to an external hostname or remote IP (e.g. `https://api.mycompany.com`).
- **Fix**: Mantis enforces local loopback testing by default (`127.0.0.1`, `localhost`). If you intentionally wish to test a remote or staging service, pass `--allow-remote` on the CLI or set `"allowRemote": true` in `mantis.config.json`.

### Error: "Refusing destructive execution without confirmation" (Exit code 2)
- **Cause**: The test plan contains `destructive` mutation endpoints (`DELETE`) and `--allow-destructive` was specified in a non-interactive shell (such as CI) without `--yes`.
- **Fix**: In automated pipelines, pass `--allow-destructive --yes` to confirm destructive mutations.

### All endpoints skipped with `no-sample-for-path-param`
- **Cause**: The endpoint path contains parameters (e.g. `/users/:id`), but no sample value was provided in `mantis.config.json`.
- **Fix**: Add a sample value to `pathParamSamples` in `mantis.config.json`:
  ```json
  {
    "pathParamSamples": {
      "id": "1",
      "userId": "usr_test123"
    }
  }
  ```

---

## 3. Test & Oracle Issues

### Finding: `no-5xx-on-bad-input`
- **Cause**: An input test case (e.g. wrong type, missing required body field) triggered an unhandled exception resulting in HTTP `500 Internal Server Error`.
- **Fix**: Check the source line referenced in the finding (e.g. `routes/users.js:42`). Add input validation (such as a Zod schema or early parameter guard) before accessing properties on `req.body` or `req.query`.

### Finding: `no-stack-trace-leak`
- **Cause**: An unhandled exception produced an error page leaking Node.js stack frames or file paths in the HTTP response.
- **Fix**: Add an Express error-handling middleware (`app.use((err, req, res, next) => { ... })`) that redacts internal stack traces in production environments.

### Finding: `auth-enforced`
- **Cause**: An endpoint with static authentication middleware responded with `200 OK` even when the request lacked credentials.
- **Fix**: Ensure your authentication middleware correctly halts the request with `res.status(401).json(...)` when tokens are missing or invalid, rather than calling `next()`.
