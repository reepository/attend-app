# Attend — Open-Source Employee Face-Recognition & Geofenced Attendance App

A lightweight, **$0 operational cost** employee attendance system built with **Astro (SSR)**, **Tailwind CSS**, **Drizzle ORM**, **PostgreSQL (Neon)**, and client-side **WASM/WebGL face recognition** (`@vladmandic/human`), ready to deploy on **Vercel**.

## Key Features

- **Zero-Cost Client-Side Face Recognition:** Face detection, landmark liveness checks, and embedding extraction run directly in the browser—no GPU servers or paid face APIs.
- **AES-256-GCM Encrypted Biometrics:** Face embeddings are L2-normalized and encrypted at the application layer before database persistence. Raw photos are never uploaded or stored.
- **Office Geofencing & IP Allowlist:** Server-side Haversine distance verification, GPS accuracy gating, and optional office Wi-Fi CIDR allowlists.
- **Kiosk (1:N) & Personal Link (1:1) Check-In:** Supports shared lobby tablets (with collision-margin and multi-face guards) and rotatable personal employee URLs.
- **Multi-Shift & Overnight Scheduling:** Concrete UTC shift instances in your configured `BUSINESS_TIMEZONE`, supporting split shifts and cross-midnight schedules.
- **Configurable Overtime & Audit Trail:** Pluggable `AUTO`, `PRE_APPROVED`, and `MANUAL_APPROVAL` overtime policies, manual admin overrides, and formula-injection-safe CSV exports.
- **Audio & Visual Feedback:** Browser Web Audio API chimes, optional `speechSynthesis` voice prompts, and high-contrast visual banners.

## 5-Minute Quickstart

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure environment variables:**
   ```bash
   cp .env.example .env
   ```
   Generate separate 32-byte hex secrets for `SESSION_SECRET`, `BIOMETRIC_ENCRYPTION_KEY`, and `KIOSK_ACCESS_TOKEN`:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
3. **Push database schema & seed initial Super Admin:**
   ```bash
   npx drizzle-kit push
   npm run db:seed
   ```
   *(Alternatively, leave the `admins` table empty and visit `/setup` in your browser to create the first Super Admin.)*
4. **Run locally:**
   ```bash
   npm run dev
   ```
5. **Run unit tests:**
   ```bash
   npm test
   ```

## Privacy & Compliance Notice (UU PDP / GDPR)

Biometric facial embeddings are classified as sensitive/special-category personal data under regulations such as Indonesia's **UU PDP (Law No. 27 of 2022)** and the **EU GDPR**. When self-hosting:
- Obtain explicit employee consent before capturing face embeddings (tracked via `biometric_consent_at`).
- Use the one-click **Wipe Face** action on `/admin/employees` to permanently erase an employee's biometric data upon offboarding or consent withdrawal.
- Keep `STORE_EXACT_COORDINATES="false"` unless exact GPS breadcrumb storage is strictly required.

## Deployment Notice

This project is designed for Vercel (`@astrojs/vercel`) + Neon Postgres. Note that the **Vercel Hobby plan** is restricted to non-commercial/personal use; commercial deployments should use a Vercel Pro plan or a self-hosted Node/Docker environment.

## License

Licensed under the [MIT License](LICENSE).
