# Attend — Open-Source Employee Face-Recognition & Geofenced Attendance App

A lightweight, **$0 operational cost** employee attendance platform built with **Next.js 16 (App Router + Turbopack)**, **React 19**, **Tailwind CSS v4**, **shadcn/ui (Base UI)**, **TanStack Query & Table**, **Drizzle ORM**, **PostgreSQL (Neon)**, and client-side **WASM/WebGL face recognition** (`@vladmandic/human`), ready to deploy on **Vercel**.

## Key Features

- **Hands-Free Client-Side Face Recognition & Anti-Spoofing:** Face detection, anti-spoof & liveness neural models (with temporal median smoothing), and embedding extraction run directly in the browser—no GPU servers or paid face APIs. Includes a configurable spoof policy (`ALLOW_AND_FLAG` vs `STRICT_BLOCK`), an admin spoof review queue, and a live diagnostic **Face Test Bench** (`/admin/face-test`).
- **Browser IndexedDB Face Cache & Offline-Resilient Kiosk PWA:** Authenticated kiosks and personal check-in links cache enrolled embeddings in IndexedDB for instant local 1:N matching, queue punches offline when connectivity drops, auto-sync on reconnect, and install as a standalone **PWA** on lobby tablets.
- **AES-256-GCM Encrypted Biometrics:** Face embeddings are L2-normalized and encrypted at the application layer before database persistence. Raw photos are never uploaded or stored.
- **Office Geofencing, IP Allowlist & Per-Shift Overrides:** Server-side Haversine distance verification, GPS accuracy gating, optional office Wi-Fi CIDR allowlists, employee-level offsite flags, and per-shift `OFFICE` / `REMOTE` overrides.
- **Weekly Schedule Matrix & Company Holidays:** Plan weekly shifts in an interactive matrix with context-menu actions, recurring weekday schedules, one-click **Copy prev week**, and **Company Holidays** that are automatically skipped when assigning shifts and excluded from payroll absences.
- **Employee Self-Service Portal & Requests:** Rotatable personal links (`/check-in/[token]`) give employees **Check-In**, **Schedule**, and **Requests** (WFH, Leave, Sick, Correction) tabs, paired with an admin approval queue (`/admin/requests`).
- **Analytics, Monthly Payroll & Audit Trail:** Dashboard attendance trend charts (14/30-day), **Monthly Payroll & Timesheet Summary** (`/admin/payroll`) with formula-injection-safe CSV exports, **Departments / Teams** filtering across schedules, payroll, and logs, configurable overtime policies (`AUTO`, `PRE_APPROVED`, `MANUAL_APPROVAL`), manual overrides, and a full **Audit Trail** (`/admin/audit-logs`).

## Tech Stack

| Layer | Technology |
| --- | --- |
| Framework | Next.js 16 (App Router, Turbopack, Server Actions) |
| UI & Styling | React 19, Tailwind CSS v4, shadcn/ui (Base UI), Lucide Icons, Recharts |
| Data & State | TanStack Query v5, TanStack Table v8, Zod v4 |
| Database | PostgreSQL (Neon) + Drizzle ORM |
| Biometrics | `@vladmandic/human` (WebGL/WASM), IndexedDB local face cache & offline queue |
| Testing & Lint | Vitest, TypeScript, ESLint (`eslint-config-next`) |

## Project Structure

The codebase follows a **feature-based architecture** with strict dependency direction (`app → features → shared`):

```text
src/
├── app/                     # Next.js App Router pages, layouts, manifest, and API route handlers
├── features/
│   ├── attendance/          # Kiosk & personal scanner, dashboard stats/trends, logs, payroll, face test bench
│   ├── auth/                # Login, setup, admin accounts, audit logs
│   ├── employees/           # Employee directory, biometric enrollment, self-service portal, requests
│   ├── settings/            # Office geofence, spoof/overtime policies, company holidays
│   └── shifts/              # Shift templates, weekly schedule matrix, recurring assignment
├── components/
│   ├── layout/              # Admin shell & sidebar navigation
│   ├── providers/           # QueryProvider, PwaRegister
│   └── ui/                  # Shared shadcn/ui primitives (Button, DataTable, DatePicker, PeriodNavigator, etc.)
├── db/                      # Drizzle schema, client, and seed script
├── hooks/                   # Shared React hooks (useTableStorageState, useIsMobile)
└── lib/                     # Shared utilities (crypto, face matching, geo, shifts, dates, IndexedDB caches, session)
```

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

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Next.js development server |
| `npm run build` | Build production bundle |
| `npm run start` | Run production server |
| `npm run lint` | Run ESLint (`eslint-config-next` + TypeScript rules) |
| `npm run typecheck` | Run TypeScript compiler check (`tsc --noEmit`) |
| `npm test` | Run Vitest unit test suite |
| `npm run db:seed` | Seed initial Super Admin account |

## Privacy & Compliance Notice (UU PDP / GDPR)

Biometric facial embeddings are classified as sensitive/special-category personal data under regulations such as Indonesia's **UU PDP (Law No. 27 of 2022)** and the **EU GDPR**. When self-hosting:
- Obtain explicit employee consent before capturing face embeddings (tracked via `biometric_consent_at`).
- Use the one-click **Wipe Face** action on `/admin/employees` to permanently erase an employee's biometric data upon offboarding or consent withdrawal.
- Keep `STORE_EXACT_COORDINATES="false"` unless exact GPS breadcrumb storage is strictly required.

## Deployment Notice

This project is designed for **Vercel** (Next.js) + **Neon Postgres**. Note that the **Vercel Hobby plan** is restricted to non-commercial/personal use; commercial deployments should use a Vercel Pro plan or a self-hosted Node/Docker environment.

## License

Licensed under the [MIT License](LICENSE).
