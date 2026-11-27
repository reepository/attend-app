# Open-Source Employee Face-Recognition Attendance App — Single Source of Truth

> **Purpose:** This document serves as the complete architectural, functional, and operational blueprint ("Single Source of Truth") for building, maintaining, and open-sourcing a zero/minimal-cost employee attendance web application built with **Astro** and deployed on **Vercel**.

---

## 1. Project Vision & Core Constraints

* **Goal:** Build a lightweight, reliable, open-source employee attendance system featuring face verification, office geofencing, multi-shift scheduling, configurable overtime tracking, and distinct audio/visual feedback for every attendance outcome.
* **Cost Constraint:** **$0 / minimal operational cost.** Strictly avoid paid third-party SaaS APIs (no AWS Rekognition, Azure Face API, Google Maps Geolocation API, paid auth providers, SMS gateways, or commercial text-to-speech APIs).
* **Deployment Target:** **Vercel** (stateless serverless/edge functions via `@astrojs/vercel`), designed so any self-hoster or open-source user can clone the repository, connect a free-tier cloud database (e.g., Neon Postgres or Turso LibSQL), and deploy in minutes.
* **Open-Source Readiness:** All business rules (timezone, office coordinates/radius, check-in/out windows, early clock-out policy, face similarity thresholds, overtime policies, access mode, and audio feedback settings) must be configurable via environment variables and/or an admin settings table—never hardcoded.

---

## 2. Tech Stack

| Layer | Technology | Rationale |
| :--- | :--- | :--- |
| **Full-Stack Framework** | **Astro (SSR Mode)** + `@astrojs/vercel` | Combines fast HTML delivery, server endpoints, middleware, and type-safe `astro:actions` in one codebase. |
| **Interactive UI Islands** | React / Preact / Svelte / Vanilla TS | Used strictly where client interactivity is needed (camera feed, GPS acquisition, face detection loop, Web Audio cues, live roster filtering). |
| **Styling** | Tailwind CSS | Fast, maintainable UI styling for admin dashboards and mobile/kiosk check-in screens. |
| **Database & ORM** | **PostgreSQL** (e.g., Neon) or **LibSQL/SQLite** (e.g., Turso) + **Drizzle ORM** | Free tiers support small-to-medium teams; serverless-friendly HTTP/WebSocket drivers avoid connection exhaustion on Vercel. |
| **Face Detection & Embeddings** | Client-side WASM/WebGL (`@vladmandic/human` or `face-api.js` + MediaPipe landmarks) | Runs entirely on the user's browser device; eliminates server GPU needs and third-party API costs. |
| **Location Verification** | Browser Geolocation API (`navigator.geolocation`) + Server-Side Haversine Math & IP Allowlist | Zero-cost physical boundary enforcement without paid map/geofencing APIs. |
| **Audio Feedback Engine** | Browser Web Audio API (synthesized tones/chimes) + optional `speechSynthesis` / local WAV/MP3 assets | Zero-cost, offline-capable, low-latency sound cues and optional spoken prompts directly in the browser. |
| **Authentication & Crypto** | Custom Session Cookies (`HttpOnly`, `Secure`, `SameSite=Lax`) + Node `crypto.scrypt` & `AES-256-GCM` | Zero external auth dependencies; full control over admin sessions, link tokens, and biometric encryption at rest. |

---

## 3. Core User Roles & Functional Requirements

### 3.1 Admin Role
* **Bootstrap & Account Management:**
  * **First Admin Creation:** Created either via a CLI seed script (`npm run db:seed`) reading initial credentials from `.env` or via a locked `/setup` route that is accessible **only** when the `admins` table is empty.
  * **Additional Admins:** Logged-in `SUPER_ADMIN` / `ADMIN` users can create, disable, rotate sessions (`session_version` bump), or reset passwords for other admin accounts inside `/admin/admins`. Public self-registration does not exist.
* **Authentication:** Secure email/username + password login backed by salted `scrypt` password hashes and opaque database-backed session cookies.
* **Office Location & Geofence Configuration:** Configure office latitude, longitude, allowed radius (in meters), maximum acceptable GPS accuracy, and optional office public IP allowlist.
* **Audio & Accessibility Configuration:** Toggle sound effects (`AUDIO_ENABLED`), mute/unmute, choose feedback mode (`CHIMES_ONLY`, `CHIMES_AND_VOICE`, `CUSTOM_AUDIO_FILES`, or `SILENT_VISUAL_ONLY`), and adjust volume.
* **Employee Management:** Create, read, update, and soft-delete (`archived_at`) employee profiles (name, unique employee code, email/department, active status, optional remote/field exemption flag, and personal link token rotation).
* **Biometric Face Enrollment:**
  * Capture 3–5 face samples per employee (front, slight left, slight right, neutral expression) via webcam during registration or profile editing.
  * Extract normalized numerical face embeddings (128D or 512D float arrays), encrypt them at the application layer before database persistence, and avoid storing raw face photos.
  * Ability to re-enroll (cleanly replacing old vectors) or permanently wipe an employee's face data with audit logging.
* **Shift Template Management:** Create, edit, and archive reusable work shifts (e.g., Morning `08:00–17:00`, Night `22:00–06:00` cross-midnight, Split shifts).
* **Shift Assignment:** Assign specific shift templates to employees for specific dates or date ranges (generating concrete shift instances).
* **Attendance Monitoring & Overrides:**
  * View real-time and historical attendance logs (filter by `shift_date`, employee, shift, status, location distance, or anomaly flags such as `MISSING_CLOCK_OUT`, `MISSING_CLOCK_IN`, `LEFT_EARLY`, `SCHEDULE_MODIFIED`).
  * Manually create, edit, or approve anomalous records (e.g., missed punches, GPS signal failure fallback, camera failure fallback, overtime approval).
* **Data Export:** Export filtered attendance and overtime reports as **CSV** (with CSV formula-injection protection and consistent `shift_date` grouping).

### 3.2 Employee Role (Frictionless, Location-Verified, Audio-Guided Check-In)
* **Access via Specific Link:** Employees open a dedicated attendance URL without needing full admin passwords:
  * **Mode A — Shared Kiosk Link (`/check-in/kiosk?token=<KIOSK_TOKEN>`):** Used on a shared tablet/laptop at the workplace entrance. System performs **1:N** face matching against employees scheduled within the active time window.
  * **Mode B — Personal Employee Link (`/check-in/<EMPLOYEE_SIGNED_TOKEN>`):** Used on an employee's own phone. System performs **1:1** face matching against that specific employee's stored embeddings.
* **Mandatory Office Area Check (Geofencing):**
  * Before submitting a punch, the browser acquires high-accuracy GPS coordinates (`enableHighAccuracy: true`) and sends `{ latitude, longitude, accuracy_meters }` with the punch payload.
  * The server computes the distance to the configured office coordinates and **rejects the punch** if the employee is outside the allowed office radius (unless the employee is explicitly flagged `allow_offsite = true`).
* **Attendance Window Enforcement:**
  * Check-in opens **`1 hour` (`60 mins`) before** scheduled shift start.
  * Check-out closes **`3 hours` (`180 mins`) after** scheduled shift end.
* **Clear Visual & Audio Feedback:** Immediate visual banner and audio confirmation (triggered *only* after server commit) showing matched employee name, shift name, punch type (`CLOCK IN` or `CLOCK OUT`), server-authoritative timestamp, verified distance from office, and explicit punctuality/status notes (e.g., `On Time`, `Within Grace (+4m)`, `Late (+12m)`, `Left Early`, `Overtime Recorded`).

---

## 4. Admin Bootstrap & Session Authentication Flow

### 4.1 First-Admin Bootstrap (Two Safe Mechanisms)
1. **CLI Seed Script (`src/db/seed.ts` — Primary):**
   * Run `npm run db:seed` during initial deployment.
   * Reads `INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_NAME`, and `INITIAL_ADMIN_PASSWORD` from `.env`.
   * Checks if any admin exists; if none exist, hashes the password using Node's built-in `crypto.scryptSync(password, salt, 64)` and inserts the first `SUPER_ADMIN` record.
2. **One-Time `/setup` Route (Fallback for Non-CLI Deployers):**
   * On `GET /setup` and `POST /setup`, query `SELECT count(*) FROM admins`.
   * If `count > 0`, immediately return `404 Not Found` or redirect to `/login`.
   * If `count === 0`, allow creating the initial `SUPER_ADMIN` account and immediately redirect to `/login`.

### 4.2 Login, Session Lifecycle & Middleware Protection
1. **Login (`POST` Astro Action `loginAdmin`):**
   * Normalize email, look up admin record, and verify password hash using timing-safe comparison (`crypto.timingSafeEqual`).
   * Enforce rate limiting / progressive backoff on failed attempts to deter brute-force attacks.
   * Generate a cryptographically random 32-byte session token (`crypto.randomBytes(32).toString('hex')`), store its SHA-256 hash alongside the admin's current `session_version` in `admin_sessions` with `expires_at` (e.g., 7 days), and set an `HttpOnly`, `Secure`, `SameSite=Lax` cookie (`admin_session`).
2. **Immediate Session Invalidation on Password Reset / Deactivation:**
   * When an admin changes their password or is deactivated (`is_active = false`), increment `admins.session_version`.
   * On every authenticated request, middleware verifies that `session.session_version === admin.session_version` and `admin.is_active === true`, immediately invalidating stolen or stale sessions across all devices.
3. **Route Protection & Security Headers (`src/middleware.ts`):**
   * Intercept all requests to `/admin/*` and `/api/export.csv`, attach `context.locals.admin`, and redirect invalid/expired sessions to `/login`.
   * Attach baseline security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY` on admin/export routes, `Permissions-Policy` scoping camera/geolocation strictly to self, and a WASM-compatible `Content-Security-Policy`).
4. **Managing Additional Admins (`/admin/admins`):**
   * Only admins with `role === 'SUPER_ADMIN'` can create new admin accounts, assign roles (`SUPER_ADMIN` vs. `ADMIN`), or force-revoke active sessions.

---

## 5. Office Geofencing & Location Verification (`src/lib/geo.ts`)

### 5.1 Distance Calculation (Haversine Formula)
Given office coordinates $(\phi_1, \lambda_1)$ and employee coordinates $(\phi_2, \lambda_2)$ in radians, with Earth radius $R = 6{,}371{,}000\text{ m}$:

$$
a = \sin^2\left(\frac{\Delta\phi}{2}\right) + \cos(\phi_1)\cos(\phi_2)\sin^2\left(\frac{\Delta\lambda}{2}\right)
$$

$$
d = 2R \cdot \text{atan2}\left(\sqrt{a}, \sqrt{1 - a}\right)
$$

### 5.2 Multi-Layer Location Validation Rules
When `GEOFENCE_ENABLED=true`, every self-service attendance punch must pass:
1. **Permission & Coordinate Presence:** If the employee denies browser location permissions or coordinates are missing/NaN, block the punch and show step-by-step browser Location Services recovery instructions.
2. **GPS Accuracy Gate:** Reject readings where reported `accuracy_meters > MAX_GPS_ACCURACY_METERS` (default `100m`) to prevent coarse cell-tower/IP estimates from spoofing proximity or causing false rejections.
3. **Radius Boundary Check:**
   * Strict check: `distance_meters <= OFFICE_RADIUS_METERS` (e.g., `100m`).
   * Optional buffer mode (configurable): `distance_meters <= OFFICE_RADIUS_METERS + min(accuracy_meters, 30)` to account for indoor GPS drift near building walls.
4. **Optional Office Wi-Fi / IP Allowlist (`ALLOWED_IP_CIDRS`):**
   * If configured, verify that the request's trusted client IP (`context.clientAddress` / Vercel edge IP) matches the office router's public IP/CIDR range—providing strong physical presence verification even when indoor GPS is weak.
5. **Data-Minimized Audit Trail:** Store `clock_in_distance_m` and `clock_out_distance_m` (plus optional opt-in raw coordinates only when `STORE_EXACT_COORDINATES=true`) on `attendance_logs` to prove compliance without unnecessary location tracking.

---

## 6. Biometric Face Matching Pipeline (Zero-Cost Architecture)

### 6.1 Enrollment Flow (Admin Browser $\rightarrow$ Server)
1. Admin opens employee face registration modal, records explicit employee biometric consent (`biometric_consent_at`), and grants camera access.
2. Client-side model detects face bounding box, checks confidence score, verifies face size/centering, and extracts **3 to 5 embeddings** across slight angle variations.
3. Client sends the array of embeddings (JSON floats, ~2–10 KB) over HTTPS to an Astro Server Action (`enrollEmployeeFace`).
4. Server validates vector dimensions, normalizes vectors (L2 normalization), encrypts each vector with `AES-256-GCM` (`BIOMETRIC_ENCRYPTION_KEY`), replaces any superseded embeddings in a single transaction, and logs the action in `audit_logs`.

### 6.2 Verification Flow (Employee Browser $\rightarrow$ Server)
1. **Location, Multi-Face & Liveness Gate (Client-Side):**
   * Acquire GPS position and verify preliminary client-side distance feedback so the employee immediately sees `"You are 35m from Office (Inside Zone)"` or `"Outside Office Area (420m away)"` before scanning.
   * **Multi-Face Crowded Kiosk Guard:** If multiple faces appear in the frame on a shared kiosk, select only the **largest/most centered foreground face** (or prompt *"Only one person in front of camera"* if two faces are nearly equal size) so bystanders are not accidentally matched.
   * Prompt a lightweight active liveness check using facial landmarks/blendshapes (e.g., natural eye blink or slight head yaw movement) to deter static photo-on-phone spoofing.
2. **Feature Extraction (Client-Side):**
   * Once liveness passes and face detection confidence exceeds threshold (e.g., `> 0.85`), extract a single normalized embedding vector.
3. **Server-Side Verification (`POST` Astro Action `submitAttendancePunch`):**
   * Server re-verifies token validity, rate limits, location coordinates/IP, shift window, and face similarity (never trust client-only geofence or face match flags).
   * Decrypts candidate embeddings in server memory only for the duration of comparison, never returning embeddings in any API response.
   * **1:1 Mode (Personal Link):** Compute cosine similarity $S(A, B) = \frac{A \cdot B}{\|A\|\|B\|}$ (or Euclidean distance $d(A, B) = \|A - B\|_2$) between the live vector and each of the employee's enrolled vectors. Take the best score.
   * **1:N Mode (Kiosk Link):** Narrow candidate pool to employees who have an active or open shift window at `now()`, compare against all candidate embeddings, and enforce **two rules**:
     1. **Threshold Rule:** Best match passes the strict similarity threshold (e.g., cosine similarity $\ge 0.65$ or Euclidean distance $\le 0.45$, calibrated to the chosen model).
     2. **Margin Rule (Collision Guard):** The gap between the best match and the second-best employee match must exceed a minimum margin (e.g., $\Delta \ge 0.08$) to prevent false positives between lookalikes.

---

## 7. Audio & Visual Feedback System (`src/lib/audio.ts`)

Audio feedback makes kiosk and mobile check-ins usable hands-free or from a few steps away (e.g., standing in front of a wall-mounted tablet) while remaining fully accessible in quiet or silent environments.

### 7.1 Zero-Cost Sound & Accessibility Architecture
* **Primary — Web Audio API Synthesizer:** Generates crisp, distinct musical chimes/tones and low-buzz error cues directly in the browser with zero external files or API fees, and unlocks `AudioContext` on first tap/click (`resume()`).
* **Optional — Browser Speech Synthesis (`window.speechSynthesis`):** Can read short status phrases (e.g., *"Clocked in, Budi Santoso"* or *"Outside office area"*) when enabled, while gracefully degrading if a browser/device lacks TTS voices.
* **Optional — Custom Audio Overrides (`public/audio/`):** Supports dropping custom `.wav`/`.mp3` files into `public/audio/` if an organization wants branded chimes or custom voice recordings.
* **Mandatory Visual Parity:** Every audio cue is paired with a high-contrast visual banner, icon, and explicit status text so deaf/hard-of-hearing users and muted kiosks receive identical information.

### 7.2 Audio Cue Matrix by Event & Edge Case

| Event / Outcome | Cue Type | Sound Character & Example Message |
| :--- | :--- | :--- |
| **Clock-In Success (On Time)** | Positive Chime | Bright ascending two-note chime (`C5 -> G5`). Optional voice: *"Clock in recorded, [Name]."* |
| **Clock-In Success (Within Grace)** | Gentle Positive Chime | Warm two-note chime (`C5 -> E5`). Optional voice: *"Clock in recorded within grace period, [Name]."* |
| **Clock-In Success (Late)** | Caution-Positive Chime | Warm two-note chime with a gentle second tone. Optional voice: *"Clock in recorded, late by [X] minutes."* |
| **Clock-Out Success** | Completion Chime | Calm resolving cadence (`G5 -> C5`). Optional voice: *"Clock out recorded, [Name]."* |
| **Clock-Out Early (`LEFT_EARLY`)** | Caution Completion Chime | Two-tone neutral cadence (`E5 -> C5`). Optional voice: *"Early clock out recorded, [Name]."* |
| **Face Not Recognized / Low Match** | Soft Reject Tone | Low neutral double-tap (`220Hz -> 185Hz`). Optional voice: *"Face not recognized, please look at the camera."* |
| **Ambiguous Match / Multiple Faces** | Retry Tone | Neutral two-tone prompt. Optional voice: *"Please step forward alone and try again."* |
| **Liveness / Anti-Spoof Failed** | Prompt Tone | Short double-blip (`330Hz, 330Hz`). Optional voice: *"Please blink or turn your head slightly."* |
| **Outside Office Location (Geofence Fail)** | Warning Buzz | Distinct low double-tone (`165Hz -> 140Hz`). Optional voice: *"Outside office area."* |
| **GPS Permission Denied / Poor Accuracy** | Alert Tone | Low two-tone alert. Optional voice: *"Location unavailable or inaccurate."* |
| **No Shift Assigned / Outside Shift Window** | Info-Reject Tone | Muted two-tone (`240Hz -> 190Hz`). Optional voice: *"No active shift assigned right now."* |
| **Duplicate Punch (Debounce Cooldown)** | Already-Logged Cue | Gentle single soft tone (`440Hz`). Optional voice: *"Attendance already recorded."* |
| **Camera / Network / System Error** | System Error Tone | Descending low alert (`200Hz -> 130Hz`). Optional voice: *"System error, please try again."* |

### 7.3 Audio Edge Cases & Browser Quirks
* **Browser Autoplay Policy (`AudioContext` suspended):** Modern browsers block unprompted sound until a user gesture occurs. Unlock/resume `AudioContext` on initial page interaction (e.g., tapping *"Start Camera"* or *"Enable Sound"*) and show a clear **"Tap to Unmute / Enable Audio"** banner if `audioContext.state === 'suspended'`.
* **Mute / Quiet Mode / Do-Not-Disturb:** Respect a persisted local toggle (`localStorage` + admin `SILENT_VISUAL_ONLY` option) so kiosks in quiet offices or employee phones in silent mode don't cause awkward surprises.
* **Rapid Back-to-Back Scans (Queueing & Overlap Prevention):** If a second scan or error happens while a chime or speech utterance is still playing, cancel/supersede stale speech (`speechSynthesis.cancel()`) and space synthesized tones cleanly (`+180ms–300ms`) so sounds do not pile up into muddy noise.
* **Missing TTS Voices or Headless/Kiosk Devices:** Never let a `speechSynthesis` error or missing voice throw an unhandled exception or block the attendance punch result; wrap audio playback in `try/catch` blocks so database recording always succeeds even if audio fails.

---

## 8. Shift Scheduling & Attendance State Machine

### 8.1 Core Time Principles
* **Store in UTC, Evaluate in Business Timezone:** All database timestamps (`starts_at_utc`, `ends_at_utc`, `clock_in_at`, `clock_out_at`) are stored in **UTC**. Shift dates and reporting boundaries are computed using a single configured `BUSINESS_TIMEZONE` (e.g., `Asia/Jakarta`).
* **Concrete Shift Instances:** Never evaluate attendance directly against recurring shift templates. When an admin assigns a shift to an employee on `shift_date` (`YYYY-MM-DD`), materialize an `employee_shifts` row with exact `starts_at_utc` and `ends_at_utc` timestamps.
* **Keyed by `employee_shift_id` (Supports Multiple/Split Shifts per Day):** Never assume only one attendance record per `(employee_id, shift_date)`. Always resolve state around the specific `employee_shift_id`.

### 8.2 Attendance Lifecycle State Machine

Each `employee_shifts` instance tracks an attendance record through explicit states:

```text
[NOT_STARTED]
     │  (Valid face + geofence scan within [starts_at - 60m, ends_at])
     ▼
[CLOCKED_IN] ──── (No clock-out by ends_at + 180m) ───► [MISSING_CLOCK_OUT] (Flagged for Admin)
     │
     │  (Valid face + geofence scan within [clock_in_at + debounce, ends_at + 180m])
     ▼
[CLOCKED_OUT] (Completed; calculate worked minutes, lateness, early departure & overtime)
```

---

## 9. Comprehensive Edge Cases & How the System Handles Them

| Category | Edge Case Scenario | System Resolution |
| :--- | :--- | :--- |
| **Unassigned Shift** | **Employee Has No Shift Assigned Today:** Employee arrives on-site, passes face & GPS checks, and scans—but admin forgot to assign a shift. | Return an explicit, actionable message (`"No active shift assigned for your account right now; please contact your admin"`) and play the no-shift audio cue instead of a generic error. |
| **Split Shifts** | **Multiple Shifts on the Same Day:** Employee works `08:00–12:00` and `14:00–18:00` on the same `shift_date`. | Anchor uniqueness to `employee_shift_id` rather than `(employee_id, shift_date)`, allowing clean separate clock-in/clock-out cycles for each shift block. |
| **Multi-Shift Collisions** | **Back-to-Back / Overlapping Windows:** Shift A ends at `17:00` (window closes `20:00`) and Shift B starts at `18:00` (window opens `17:00`). Employee scans at `17:30`. | **Session-First Priority:** Always check if the employee currently has an `OPEN` (`CLOCKED_IN`) session before looking for a new shift to clock into. At `17:30`, the scan closes Shift A (`CLOCKED_OUT`). A subsequent scan (after debounce) opens Shift B (`CLOCKED_IN`). |
| **Overnight Rollover** | **Cross-Midnight Shift & Reporting Dates:** Shift starts `22:00` Monday and ends `06:00` Tuesday (with overtime window until `09:00` Tuesday). | Anchor `shift_date` to Monday (`starts_at_utc` = Mon 22:00 local, `ends_at_utc` = Tue 06:00 local). Admin logs and CSV exports group/filter consistently by `shift_date` so overnight shifts don't split across two report days. |
| **Early Clock-Out** | **Leaving Before Shift Ends:** Employee clocks out 2 hours prior to `scheduled_end` (e.g., sick leave or half-day). | Controlled by `EARLY_CLOCKOUT_POLICY` (`ALLOW_AND_FLAG` vs. `REQUIRE_ADMIN`): by default, permit clock-out, compute actual `regular_minutes`, set `departure_status = 'LEFT_EARLY'`, and surface a badge for admin review. |
| **Lateness & Grace** | **Boundary & Grace Clarity:** Shift starts `09:00`, grace period is `5 mins`, employee scans at `09:00:00`, `09:04`, vs. `09:12`. | Evaluate `<= scheduled_start` as `ON_TIME`, `<= scheduled_start + grace` as `WITHIN_GRACE` (`late_minutes = 0` or tracked separately), and `> grace` as `LATE`—displaying the exact distinction clearly to the employee. |
| **Missed Clock-In** | **Never Clocked In, Scans Near Shift End:** Employee forgot morning scan (or session expired) and scans 15 mins before shift end. | Because `now()` is still inside `[starts_at - 60m, ends_at]`, a `NOT_STARTED` shift clocks them in (flagged `LATE`); if `now() > ends_at` with no prior `CLOCKED_IN` log, reject self-service clock-out (`"No active clock-in found; contact admin"`) so admins can record a `MISSING_CLOCK_IN` override. |
| **Forgotten Clock-Out** | **Forgot to Clock Out Yesterday:** Employee clocks in Monday `08:00`, never clocks out, and scans Tuesday `07:45`. | Once Monday's `ends_at + 3h` passes, Monday's session is expired/flagged `MISSING_CLOCK_OUT` (via lazy evaluation on next scan or scheduled check). Tuesday's `07:45` scan starts a fresh `CLOCKED_IN` session for Tuesday. |
| **Shift Edited Mid-Shift** | **Admin Edits Shift Hours After Employee Clocked In:** Employee clocks in at `08:00` for `08:00–16:00`; at `11:00` admin extends shift to `18:00`. | Keep the original snapshotted `scheduled_start_utc` / `scheduled_end_utc` on `attendance_logs` and mark `schedule_modified = true` with a button for the admin to explicitly sync or keep the original schedule. |
| **Network Retry / Double Tap** | **Timeout Retry or Double Scan:** Mobile network blips during check-in, client retries, or user taps twice within 15 seconds. | Enforce a server-side **punch debounce cooldown** (`120s`) + transactional row locking on `employee_shift_id` so retries safely return the existing punch (`"Already recorded at HH:MM"`) instead of flipping state to `CLOCKED_OUT`. |
| **Crowded Kiosk** | **Multiple Faces in Frame:** Two employees stand in front of a shared kiosk tablet simultaneously. | Client detector selects only the dominant foreground face (or asks bystanders to step back if two faces are similarly sized), and server enforces the `FACE_SECOND_BEST_MARGIN` collision check. |
| **Location / Geofence** | **Outside Office Radius or Indoor GPS Drift:** Employee scans from home (`340m` away) or indoor walls drop GPS accuracy to `250m`. | Reject punches outside `OFFICE_RADIUS_METERS` (unless `allow_offsite = true`), enforce `MAX_GPS_ACCURACY_METERS`, and support `ALLOWED_IP_CIDRS` office Wi-Fi fallback. |
| **Hardware / Camera** | **Webcam Locked by Another Tab / Poor Lighting:** Browser denies camera or another app holds the webcam lock. | Display specific recovery guidance (close other camera apps, check browser permissions, improve lighting) and allow admins to log a `ADMIN_MANUAL` punch fallback. |

---

## 10. Overtime Scheme (Configurable Policy Engine)

Store raw timestamps first and pass completed sessions through a pluggable `calculateOvertime()` module (`src/lib/overtime.ts`) supporting three configurable modes:

1. **`AUTO` (Automatic Post-Shift Overtime):**
   * Any minutes worked between `scheduled_end` and `actual_clock_out` (capped at `scheduled_end + 3h`) are recorded as `raw_overtime_minutes`.
   * Applies configurable **minimum threshold** (e.g., ignore `< 15 mins` incidental stay) and **rounding interval** (e.g., round down to nearest `15` or `30` mins).
2. **`PRE_APPROVED` (Scheduled/Approved Overtime Only):**
   * Overtime only accrues if the `employee_shifts` assignment has `allow_overtime = true` (with an optional `max_overtime_minutes` cap).
3. **`MANUAL_APPROVAL` (Pending Review):**
   * System calculates `raw_overtime_minutes` automatically, sets `overtime_status = 'PENDING'`, and counts `approved_overtime_minutes` toward payroll exports only after an admin approves it in the dashboard.

**Formula Summary (for completed `CLOCKED_OUT` logs):**

$$
\text{Effective Start} = \max(\text{actual\_clock\_in}, \text{scheduled\_start})
$$

$$
\text{Effective Regular End} = \min(\text{actual\_clock\_out}, \text{scheduled\_end})
$$

$$
\text{Regular Minutes} = \max(0, \text{Effective Regular End} - \text{Effective Start})
$$

$$
\text{Raw Overtime Minutes} = \max(0, \text{actual\_clock\_out} - \text{scheduled\_end})
$$

---

## 11. Backend Security, Threat Model & Privacy Architecture

Because biometric embeddings and employee attendance records are sensitive personal data, the backend enforces defense-in-depth across four threat surfaces:

### 11.1 Biometric & Location Data Protection
* **Application-Layer Encryption at Rest (`AES-256-GCM`):** Face embeddings are irreplaceable—unlike passwords, an employee cannot reset their face if a database leaks. Encrypt every face embedding vector using a dedicated `BIOMETRIC_ENCRYPTION_KEY` (separate from `SESSION_SECRET`) with a random 12-byte IV per record before inserting into `employee_face_embeddings`.
* **Zero Embedding Exposure to Clients:** Never return decrypted or encrypted face vectors in any client-facing API response or page props. All vector comparisons occur strictly inside server-side actions.
* **No Raw Biometric Photos:** Never upload or persist raw facial images or video frames on the server or database.
* **Location Data Minimization:** By default (`STORE_EXACT_COORDINATES=false`), store only the computed distance (`clock_in_distance_m`, `clock_out_distance_m`) and verification boolean rather than historical GPS breadcrumb trails.

### 11.2 Endpoint Abuse, Replay & Token Lifecycle Defenses
* **Constant-Time Token Verification & Rotation:** Validate `KIOSK_ACCESS_TOKEN` and employee `personal_token` values using `crypto.timingSafeEqual`. Support one-click token rotation/revocation for personal employee links and kiosk tablets if a link is leaked or a device is lost.
* **Server-Authoritative Timestamps & Anti-Replay:** Ignore client-sent clocks; generate all punch timestamps exclusively on the server (`new Date()`), enforce punch debounce windows, and require valid active shift state transitions.
* **Server-Side Rate Limiting:** Apply rate limiting (by IP + token/route) on `/login`, `/setup`, and attendance punch actions to block brute-force logins, embedding probing/hill-climbing attacks, and database spam.
* **Trusted IP Extraction:** When evaluating `ALLOWED_IP_CIDRS`, use Astro's `context.clientAddress` / Vercel's trusted edge headers (`x-vercel-forwarded-for`) rather than unverified client-spoofable headers.
* **Strict Payload Validation:** Validate every incoming punch request with Zod schemas (checking vector length, finite numbers, valid coordinate bounds `[-90, 90]` / `[-180, 180]`, and rejecting oversized payloads).

### 11.3 Astro & Vercel Hardening
* **Framework Patch Hygiene & CSRF Protection:** Keep `astro` and `@astrojs/vercel` updated to patched versions; keep Astro's CSRF origin check (`security.checkOrigin: true`) enabled.
* **HTTP Security Headers:** Enforce `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY` on admin/export routes, `Permissions-Policy`, and a `Content-Security-Policy` tailored for self-hosted WASM models.
* **Safe Error Handling:** Catch internal database/crypto errors on the server, log details privately, and return sanitized error codes/messages to the browser (never leak SQL queries, environment variable names, or stack traces).
* **Open-Source Secret Hygiene:** Enforce `.gitignore` rules for `.env*`, local SQLite files, and test biometric fixtures; document secret rotation and non-commercial Vercel Hobby plan terms in `README.md`.

### 11.4 Regulatory & Privacy Compliance (UU PDP / GDPR Alignment)
* **Specific / Special-Category Personal Data:** Biometric templates are regulated as specific/sensitive personal data (e.g., Indonesia's **UU PDP** Law No. 27 of 2022 and **GDPR**).
* **Consent, Retention & Right to Erasure:** Provide an explicit consent acknowledgment during face enrollment, restrict biometric enrollment/deletion to authorized admins, log all sensitive actions in `audit_logs`, and provide a one-click **"Wipe Biometric Data"** action that permanently deletes an employee's rows from `employee_face_embeddings` upon offboarding or consent withdrawal.

---

## 12. Database Schema (`src/db/schema.ts`)

Designed for PostgreSQL (Neon) or SQLite/LibSQL (Turso):

### 12.1 `admins`
* `id` (UUID / Text PK)
* `email` (Text, Unique, Not Null)
* `name` (Text, Not Null)
* `password_hash` (Text, Not Null — `salt:derivedKey` from `scrypt`)
* `role` (Enum: `SUPER_ADMIN`, `ADMIN`, Default `ADMIN`)
* `session_version` (Integer, Default `1` — incremented on password reset/deactivation to revoke active cookies)
* `is_active` (Boolean, Default `true`)
* `created_at` (Timestamp UTC)

### 12.2 `admin_sessions`
* `id` (Text PK — SHA-256 hash of session token)
* `admin_id` (FK -> `admins.id`, Cascade Delete)
* `session_version` (Integer, Not Null)
* `user_agent` (Text, Nullable)
* `expires_at` (Timestamp UTC)
* `created_at` (Timestamp UTC)

### 12.3 `office_settings` (Optional DB Override for Env Config)
* `id` (Integer PK, Singleton `1`)
* `office_name` (Text, Default `'Main Office'`)
* `latitude` (Real, Nullable)
* `longitude` (Real, Nullable)
* `radius_meters` (Integer, Default `100`)
* `max_gps_accuracy_meters` (Integer, Default `100`)
* `geofence_enabled` (Boolean, Default `true`)
* `audio_mode` (Enum: `CHIMES_ONLY`, `CHIMES_AND_VOICE`, `CUSTOM_AUDIO_FILES`, `SILENT_VISUAL_ONLY`, Default `'CHIMES_ONLY'`)
* `early_clockout_policy` (Enum: `ALLOW_AND_FLAG`, `REQUIRE_ADMIN`, Default `'ALLOW_AND_FLAG'`)
* `updated_at` (Timestamp UTC)

### 12.4 `employees`
* `id` (UUID / Text PK)
* `employee_code` (Text, Unique, Not Null — e.g., `EMP-001`)
* `full_name` (Text, Not Null)
* `department` (Text, Nullable)
* `personal_token_hash` (Text, Unique — SHA-256 hash of personal check-in token; rotatable)
* `allow_offsite` (Boolean, Default `false` — exempts field/remote staff from office geofence)
* `biometric_consent_at` (Timestamp UTC, Nullable)
* `is_active` (Boolean, Default `true`)
* `archived_at` (Timestamp UTC, Nullable)
* `created_at` (Timestamp UTC)

### 12.5 `employee_face_embeddings`
* `id` (UUID / Text PK)
* `employee_id` (FK -> `employees.id`, Cascade Delete)
* `embedding_ciphertext` (Text, Not Null — `AES-256-GCM` encrypted float array)
* `encryption_iv` (Text, Not Null — base64/hex 12-byte IV)
* `encryption_tag` (Text, Not Null — base64/hex authentication tag)
* `model_version` (Text, Not Null — prevents comparing vectors from incompatible models)
* `sample_label` (Text — e.g., `front`, `left`, `right`)
* `created_at` (Timestamp UTC)

### 12.6 `shifts` (Reusable Templates)
* `id` (UUID / Text PK)
* `name` (Text, Not Null — e.g., `Morning Shift`)
* `start_time` (Text, Not Null — `HH:MM` in 24h business timezone)
* `end_time` (Text, Not Null — `HH:MM` in 24h business timezone)
* `crosses_midnight` (Boolean, Default `false`)
* `grace_late_minutes` (Integer, Default `5`)
* `archived_at` (Timestamp UTC, Nullable)

### 12.7 `employee_shifts` (Assigned Shift Instances)
* `id` (UUID / Text PK)
* `employee_id` (FK -> `employees.id`)
* `shift_id` (FK -> `shifts.id`)
* `shift_date` (Text `YYYY-MM-DD` in business timezone — canonical date for reporting/exports)
* `starts_at_utc` (Timestamp UTC, Not Null)
* `ends_at_utc` (Timestamp UTC, Not Null)
* `allow_overtime` (Boolean, Default `true`)
* `max_overtime_minutes` (Integer, Default `180`)
* *Unique Constraint:* `(employee_id, shift_id, shift_date)` (supports split shifts on the same day)

### 12.8 `attendance_logs`
* `id` (UUID / Text PK)
* `employee_id` (FK -> `employees.id`)
* `employee_shift_id` (FK -> `employee_shifts.id`, Unique)
* `shift_date` (Text `YYYY-MM-DD` — denormalized from `employee_shifts` for fast overnight-safe queries/exports)
* `scheduled_start_utc` (Timestamp UTC — snapshotted at creation)
* `scheduled_end_utc` (Timestamp UTC — snapshotted at creation)
* `schedule_modified` (Boolean, Default `false` — flagged if shift times changed after punch)
* `clock_in_at` (Timestamp UTC, Nullable)
* `clock_in_distance_m` (Real, Nullable)
* `clock_in_lat` (Real, Nullable — populated only if `STORE_EXACT_COORDINATES=true`)
* `clock_in_lng` (Real, Nullable — populated only if `STORE_EXACT_COORDINATES=true`)
* `clock_out_at` (Timestamp UTC, Nullable)
* `clock_out_distance_m` (Real, Nullable)
* `clock_out_lat` (Real, Nullable — populated only if `STORE_EXACT_COORDINATES=true`)
* `clock_out_lng` (Real, Nullable — populated only if `STORE_EXACT_COORDINATES=true`)
* `status` (Enum: `CLOCKED_IN`, `CLOCKED_OUT`, `MISSING_CLOCK_OUT`, `MISSING_CLOCK_IN`, `EXCUSED`)
* `punctuality` (Enum: `ON_TIME`, `WITHIN_GRACE`, `LATE`, `EARLY`)
* `departure_status` (Enum: `NORMAL`, `LEFT_EARLY`, `OVERTIME`, `INCOMPLETE`)
* `late_minutes` (Integer, Default `0`)
* `early_leave_minutes` (Integer, Default `0`)
* `regular_minutes` (Integer, Default `0`)
* `raw_overtime_minutes` (Integer, Default `0`)
* `approved_overtime_minutes` (Integer, Default `0`)
* `overtime_status` (Enum: `NONE`, `PENDING`, `APPROVED`, `REJECTED`)
* `match_confidence` (Real, Nullable)
* `punch_source` (Enum: `FACE_KIOSK`, `FACE_PERSONAL`, `ADMIN_MANUAL`)
* `admin_note` (Text, Nullable)
* `created_at` (Timestamp UTC)
* `updated_at` (Timestamp UTC)

### 12.9 `audit_logs`
* `id` (UUID / Text PK)
* `actor_admin_id` (FK -> `admins.id`, Nullable)
* `action` (Text — e.g., `BOOTSTRAP_ADMIN`, `CREATE_ADMIN`, `REVOKE_ADMIN_SESSIONS`, `ROTATE_TOKEN`, `UPDATE_GEOFENCE`, `ENROLL_FACE`, `WIPE_FACE_DATA`, `OVERRIDE_ATTENDANCE`, `EXPORT_CSV`)
* `target_type` (Text)
* `target_id` (Text)
* `metadata` (JSONB / Text)
* `created_at` (Timestamp UTC)

---

## 13. Repository Architecture (`src/` Layout)

```text
├── public/
│   ├── audio/                   # Optional custom WAV/MP3 sound overrides
│   └── models/                  # Self-hosted face detection & recognition model weights
├── src/
│   ├── actions/                 # Type-safe Astro Server Actions (Zod-validated)
│   │   ├── auth.ts              # First-admin setup, admin login/logout, create admin, revoke sessions
│   │   ├── settings.ts          # Office geofence coordinates, radius, early clock-out & audio settings
│   │   ├── employees.ts         # Employee CRUD, token rotation, encrypted face enrollment & wipe
│   │   ├── shifts.ts            # Shift templates & employee shift assignments
│   │   └── attendance.ts        # Geofenced face punch submission & admin overrides
│   ├── components/
│   │   ├── ui/                  # Reusable Astro/Tailwind UI primitives
│   │   └── islands/             # Client-side interactive islands
│   │       ├── FaceEnrollModal.tsx    # Multi-angle webcam capture & embedding extractor
│   │       └── AttendanceScanner.tsx  # GPS geofence check, multi-face guard, liveness, audio & punch UI
│   ├── db/
│   │   ├── index.ts             # Serverless DB connection setup
│   │   ├── schema.ts            # Drizzle ORM table definitions
│   │   └── seed.ts              # CLI bootstrap script for first SUPER_ADMIN & sample shifts
│   ├── lib/
│   │   ├── auth.ts              # scrypt password hashing, session version checks, timing-safe tokens
│   │   ├── crypto.ts            # AES-256-GCM biometric embedding encryption/decryption
│   │   ├── rate-limit.ts        # Sliding-window / token-bucket rate limiter for auth & punches
│   │   ├── audio.ts             # Web Audio API chimes, optional TTS & audio edge-case handling
│   │   ├── geo.ts               # Haversine distance, GPS accuracy check, trusted IP CIDR allowlist
│   │   ├── face.ts              # Cosine similarity / Euclidean distance & threshold checks
│   │   ├── shifts.ts            # Timezone conversion, window math, split/overnight session resolver
│   │   ├── overtime.ts          # Pluggable overtime calculation strategies
│   │   └── csv.ts               # Safe CSV generator with formula-injection escaping
│   ├── middleware.ts            # Protects /admin/* routes, locks /setup, sets security headers
│   └── pages/
│       ├── index.astro          # Landing / portal selector
│       ├── setup.astro          # One-time first admin creation (auto-locks once admin exists)
│       ├── login.astro          # Admin login page
│       ├── check-in/
│       │   ├── kiosk.astro      # Shared kiosk scanner (?token=...)
│       │   └── [token].astro    # Personal employee scanner
│       ├── admin/
│       │   ├── index.astro      # Daily attendance dashboard & quick stats
│       │   ├── employees.astro  # Employee list, add/edit, token rotation, face enrollment/wipe
│       │   ├── shifts.astro     # Shift templates & calendar/bulk shift assignment
│       │   ├── logs.astro       # Full attendance logs, distance audit, anomaly & overtime approval
│       │   ├── admins.astro     # Manage admin accounts & force session revocation (SUPER_ADMIN only)
│       │   └── settings.astro   # Configure office GPS coordinates, radius, IP allowlist & audio
│       └── api/
│           └── export.csv.ts    # Authenticated CSV download endpoint
├── .env.example
├── astro.config.mjs             # Configured with output: 'server', checkOrigin: true & @astrojs/vercel
└── package.json
```

---

## 14. Environment Configuration (`.env.example`)

```dotenv
# Database (Neon Postgres or Turso LibSQL)
DATABASE_URL="postgresql://user:password@host/dbname?sslmode=require"

# Security, Sessions & Biometric Encryption (Generate separate 32-byte hex keys!)
SESSION_SECRET="replace-with-32-byte-random-hex-string"
BIOMETRIC_ENCRYPTION_KEY="replace-with-separate-32-byte-random-hex-string"
KIOSK_ACCESS_TOKEN="replace-with-long-random-kiosk-token"

# Rate Limiting
LOGIN_MAX_ATTEMPTS_PER_15M=10
PUNCH_MAX_ATTEMPTS_PER_MINUTE=20

# Initial Admin Bootstrap (Used by `npm run db:seed`)
INITIAL_ADMIN_EMAIL="admin@example.com"
INITIAL_ADMIN_NAME="System Admin"
INITIAL_ADMIN_PASSWORD="ChangeMeImmediately123!"

# Business & Shift Rules
BUSINESS_TIMEZONE="Asia/Jakarta"
CHECKIN_EARLY_WINDOW_MINUTES=60
CHECKOUT_LATE_WINDOW_MINUTES=180
PUNCH_DEBOUNCE_SECONDS=120
EARLY_CLOCKOUT_POLICY="ALLOW_AND_FLAG"

# Office Geofencing & Location Verification
GEOFENCE_ENABLED="true"
OFFICE_LATITUDE="-6.9175"
OFFICE_LONGITUDE="107.6191"
OFFICE_RADIUS_METERS=100
MAX_GPS_ACCURACY_METERS=100
STORE_EXACT_COORDINATES="false"
ALLOWED_IP_CIDRS=""

# Audio & Visual Feedback Settings
AUDIO_MODE="CHIMES_ONLY"
AUDIO_VOLUME=0.8

# Face Matching Calibration
FACE_MODEL_VERSION="human-v1"
FACE_SIMILARITY_THRESHOLD=0.65
FACE_SECOND_BEST_MARGIN=0.08

# Overtime Policy (AUTO | PRE_APPROVED | MANUAL_APPROVAL)
OVERTIME_MODE="MANUAL_APPROVAL"
OVERTIME_MIN_THRESHOLD_MINUTES=15
OVERTIME_ROUNDING_MINUTES=15
```

---

## 15. Security, Privacy & Open-Source Best Practices Checklist

* **Separate Cryptographic Secrets:** Never reuse `SESSION_SECRET` as `BIOMETRIC_ENCRYPTION_KEY` or `KIOSK_ACCESS_TOKEN`.
* **Never Return Embeddings to the Client:** Audit all Astro Actions and API endpoints to guarantee `employee_face_embeddings` rows never leave the server.
* **Admin Account & Token Lifecycle:** Enforce empty-table lock on `/setup`, `SUPER_ADMIN` checks on `/admin/admins`, `session_version` invalidation on password reset/deactivation, and one-click token rotation for kiosk and personal employee links.
* **Geofence & Spoofing Integrity:** Always validate GPS coordinates, accuracy bounds, and IP allowlists server-side inside the punch action; require HTTPS (automatic on Vercel) so `navigator.geolocation` and `getUserMedia` work reliably.
* **Biometric Privacy & Erasure:** Require explicit consent tracking (`biometric_consent_at`), provide a one-click **"Wipe Biometric Data"** button for offboarded employees, and record every sensitive action in `audit_logs`.
* **Vercel Serverless Guardrails:** Keep `@astrojs/vercel` updated, avoid local disk writes at runtime, and serve static ML models and optional custom audio files from `public/`.
* **CSV Export Safety:** Prefix any exported string field starting with `=`, `+`, `-`, `@`, `\t`, or `\r` with a single quote (`'`) to prevent spreadsheet formula injection attacks, and filter/group consistently by `shift_date`.
* **Open-Source Documentation (`README.md`):** Include a 5-minute quickstart, biometric privacy compliance disclaimer (UU PDP / GDPR), Vercel Hobby plan non-commercial usage notice, and an MIT or Apache-2.0 `LICENSE` file.

---

## 16. Phased Implementation Roadmap

### Phase 1: Foundation, Security Core & Shift Engine (Core MVP)
* [ ] Initialize Astro project with Tailwind CSS, Drizzle ORM, Zod, and `@astrojs/vercel`.
* [ ] Implement `lib/auth.ts` (`scrypt` hashing, `session_version` cookie validation, timing-safe token checks), `lib/crypto.ts` (`AES-256-GCM` embedding encryption), and `lib/rate-limit.ts`.
* [ ] Implement database schema (`admins`, `admin_sessions`, `office_settings`, `employees`, `employee_face_embeddings`, `shifts`, `employee_shifts`, `attendance_logs`, `audit_logs`).
* [ ] Build first-admin bootstrap (`db/seed.ts` CLI script + auto-locking `/setup` page) and session-based admin authentication (`login.astro`, middleware route protection + security headers, `/admin/admins`).
* [ ] Build Admin CRUD for **Employees** (with personal token rotation) and **Shift Templates**, plus **Shift Assignment** (converting local shift dates/times into UTC timestamps).
* [ ] Implement the core punch state machine (`lib/shifts.ts`) with `[start - 1h, end + 3h]` enforcement, split-shift support, early clock-out handling, transactional debounce cooldown, and `MISSING_CLOCK_OUT` / `MISSING_CLOCK_IN` handling.

### Phase 2: Office Geofencing, Audio Feedback & Biometric Face Pipeline
* [ ] Implement `lib/geo.ts` (Haversine distance calculation, GPS accuracy check, trusted IP CIDR allowlist) and `/admin/settings` UI for configuring office coordinates, radius, early clock-out policy, and audio preferences.
* [ ] Implement `lib/audio.ts` (Web Audio API synthesized chimes, optional speech synthesis, autoplay/mute/debounce/accessibility handling).
* [ ] Bundle lightweight browser face detection + embedding model in `public/models/`.
* [ ] Build `FaceEnrollModal` island for capturing 3–5 multi-angle face embeddings per employee with consent confirmation and admin face-wipe support.
* [ ] Implement `lib/face.ts` (vector normalization, cosine similarity, threshold + second-best margin checks).
* [ ] Build `AttendanceScanner` island combining GPS geofence verification, multi-face kiosk guard, active liveness prompt (blink/head turn), server-confirmed audio/visual feedback, and face capture on `/check-in/kiosk` and `/check-in/[token]`.

### Phase 3: Overtime, Overrides & CSV Export
* [ ] Implement pluggable `lib/overtime.ts` (`AUTO`, `PRE_APPROVED`, `MANUAL_APPROVAL`).
* [ ] Build Admin Attendance Logs page with `shift_date` filters, distance audit display, anomaly highlights (`MISSING_CLOCK_OUT`, `MISSING_CLOCK_IN`, `LEFT_EARLY`, `LATE`, `SCHEDULE_MODIFIED`), overtime approval buttons, and manual punch override modal.
* [ ] Build `/api/export.csv` endpoint with `shift_date`-range filtering and formula-injection sanitization.

### Phase 4: Hardening & Open-Source Release
* [ ] Add unit tests (Vitest) covering `AES-256-GCM` biometric encryption, `session_version` revocation, Haversine geofence edge cases, split shifts, overnight rollover, forgotten clock-outs, debounce idempotency, audio cue mapping, and overtime rounding.
* [ ] Write complete `README.md`, `.env.example`, `SECURITY.md`, and `CONTRIBUTING.md`, and verify one-click Vercel deployment.