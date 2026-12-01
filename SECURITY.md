# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in this project, please **do not** open a public GitHub issue. Instead, report it privately to the repository maintainers with:
- A description of the vulnerability and potential impact
- Steps to reproduce or a minimal proof of concept

## Security Architecture Highlights

- **Biometric Encryption at Rest:** Face embeddings are encrypted using `AES-256-GCM` with a random 12-byte IV per record (`BIOMETRIC_ENCRYPTION_KEY`) and are never returned to client browsers.
- **Password & Session Hardening:** Admin passwords use salted `crypto.scrypt` hashes with timing-safe comparison. Sessions store SHA-256 token hashes in `adminSessions` and validate `session_version` on every request for instant global revocation.
- **Server-Authoritative Verification:** Geofence distance, IP CIDR allowlists, shift windows, and punch debounce cooldowns are enforced strictly on the server.
- **Secret Hygiene:** Never reuse `SESSION_SECRET`, `BIOMETRIC_ENCRYPTION_KEY`, or `KIOSK_ACCESS_TOKEN`, and never commit `.env` files.

