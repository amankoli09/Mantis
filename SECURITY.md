# Security Policy

Mantis takes security seriously. As a tool designed to analyze API endpoints and detect runtime security regressions (such as stack trace leaks, broken authentication, and 5xx crashes), we hold ourselves to high security and privacy standards.

---

## ⚠️ Warning: Do Not Submit Sensitive Data

**Never submit real secrets, production credentials, proprietary tokens, customer data, or internal enterprise URLs in public GitHub issues, discussions, or pull requests.**

When reporting any issue:
- Use sanitized dummy values (e.g. `http://127.0.0.1:3000`, `user@example.com`, `Bearer secret_token_xyz`).
- Scrub stack traces and server logs of any private network identifiers or confidential source code.

---

## 🔒 Reporting a Vulnerability

If you believe you have found a security vulnerability in Mantis itself (such as a flaw in Host Guard, DNS pinning bypass, secret redaction failure, SSRF vulnerability, or malicious AST parsing crash), please report it responsibly.

### Reporting Channels

1. **GitHub Private Vulnerability Reporting (Preferred)**:
   If enabled on this repository, please submit your report via the **[Security Advisories](https://github.com/amankoli1206/Mantis/security/advisories/new)** tab on GitHub. This keeps the vulnerability report private until a patch is ready.

2. **Owner Email Contact**:
   If private vulnerability reporting is not available on GitHub, please email the repository owner at:
   `[OWNER CONFIGURATION REQUIRED: Replace with security contact email, e.g. amankoli1206@gmail.com]`

Please **do not** report security vulnerabilities through public GitHub issues.

### What to Include in Your Report

To help us triage and reproduce the issue quickly, please provide:
- A clear description of the vulnerability and its potential impact.
- Exact steps to reproduce the issue (including a minimal Express route or fixture).
- Proof of Concept (PoC) code or requests demonstrating the bypass or vulnerability.
- Mantis version, Node.js version, and operating system.
- Any suggested remediations or mitigations if you have them.

---

## 🛡 Network Safety Model

Mantis sends active HTTP requests to your local running services when running `mantis test`. Please be aware:
- Testing against running services should only be executed against **isolated development or staging environments** that you own and are authorized to test.
- By default, Mantis strictly enforces **Host Guard**, pinning base URLs to local loopback addresses (`127.0.0.1`, `localhost`, `[::1]`) with proxy bypass and SSRF protection.
- When submitting reproduction cases, ensure all Base URLs use local loopback addresses and do not point to remote or third-party hosts.

---

## 🎯 Response Target & Triage

- **Initial Response Target**: We aim to acknowledge new security vulnerability reports within **48 to 72 hours**. *(Please note that this is a reasonable target rather than a legally binding SLA).*
- **Triage & Remediation**: We will keep the reporter informed of our progress as we triage the vulnerability, prepare a fix, and coordinate a public security release and CVE/GHSA advisory.

---

## 📦 Supported Versions

Because Mantis is currently in pre-release (`0.1.0-alpha`), active security updates and patches are provided exclusively for the latest commit on the `main` branch.

| Version | Supported |
| :--- | :--- |
| `0.1.0-alpha.x` / `main` | ✅ Yes |
| `< 0.1.0` | ❌ No |
