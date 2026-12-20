# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in this project, please **do not** open a public GitHub issue. Instead, report it privately to the repository maintainers with:
- A description of the vulnerability and potential impact
- Steps to reproduce or a minimal proof of concept

## Security Architecture Highlights

- **Biometric Encryption at Rest:** Face embeddings are encrypted in PostgreSQL using `AES-256-GCM` with a random 12-byte IV per record (`BIOMETRIC_ENCRYPTION_KEY`). Raw camera frames and photos are never uploaded or stored.
- **Authenticated Local Face Cache:** For fast browser-side matching on kiosks and personal links, decrypted embeddings are served only over authenticated `/api/attendance/face-cache` requests (valid `KIOSK_ACCESS_TOKEN`, personal employee token, or admin session) and stored locally in IndexedDB.
- **Anti-Spoof & Liveness Controls:** Client-side anti-spoof and liveness neural models evaluate multiple frames with temporal median smoothing. Admins can enforce `STRICT_BLOCK` or `ALLOW_AND_FLAG` review policies and adjust the minimum anti-spoof threshold in Settings.
- **Password & Session Hardening:** Admin passwords use salted `crypto.scrypt` hashes with timing-safe comparison. Sessions store SHA-256 token hashes in `adminSessions` and validate `session_version` on every request for instant global revocation.
- **Server-Authoritative Verification:** Geofence distance, IP CIDR allowlists, shift windows, bounded offline punch timestamps, and punch debounce cooldowns are enforced strictly on the server.
- **Secret Hygiene:** Never reuse `SESSION_SECRET`, `BIOMETRIC_ENCRYPTION_KEY`, or `KIOSK_ACCESS_TOKEN`, and never commit `.env` files.
