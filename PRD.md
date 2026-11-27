# Open-Source Employee Face-Recognition Attendance App — Single Source of Truth

> **Purpose:** This document serves as the complete architectural, functional, and operational blueprint ("Single Source of Truth") for building, maintaining, and open-sourcing a zero/minimal-cost employee attendance web application built with **Astro** and deployed on **Vercel**.

---

## 1. Project Vision & Core Constraints

* **Goal:** Build a lightweight, reliable, open-source employee attendance system featuring face verification, office geofencing, multi-shift scheduling, and configurable overtime tracking.
* **Cost Constraint:** **$0 / minimal operational cost.** Strictly avoid paid third-party SaaS APIs (no AWS Rekognition, Azure Face API, Google Maps Geolocation API, paid auth providers, or SMS gateways).
* **Deployment Target:** **Vercel** (stateless serverless/edge functions via `@astrojs/vercel`), designed so any self-hoster or open-source user can clone the repository, connect a free-tier cloud database (e.g., Neon Postgres or Turso LibSQL), and deploy in minutes.
* **Open-Source Readiness:** All business rules (timezone, office coordinates/radius, check-in/out windows, face similarity thresholds, overtime policies, access mode) must be configurable via environment variables and/or an admin settings table—never hardcoded.

---

## 2. Tech Stack

| Layer | Technology | Rationale |
| :--- | :--- | :--- |
| **Full-Stack Framework** | **Astro (SSR Mode)** + `@astrojs/vercel` | Combines fast HTML delivery, server endpoints, middleware, and type-safe `astro:actions` in one codebase. |
| **Interactive UI Islands** | React / Preact / Svelte / Vanilla TS | Used strictly where client interactivity is needed (camera feed, GPS acquisition, face detection loop, live roster filtering). |
| **Styling** | Tailwind CSS | Fast, maintainable UI styling for admin dashboards and mobile/kiosk check-in screens. |
| **Database & ORM** | **PostgreSQL** (e.g., Neon) or **LibSQL/SQLite** (e.g., Turso) + **Drizzle ORM** | Free tiers support small-to-medium teams; serverless-friendly HTTP/WebSocket drivers avoid connection exhaustion on Vercel. |
| **Face Detection & Embeddings** | Client-side WASM/WebGL (`@vladmandic/human` or `face-api.js` + MediaPipe landmarks) | Runs entirely on the user's browser device; eliminates server GPU needs and third-party API costs. |
| **Location Verification** | Browser Geolocation API (`navigator.geolocation`) + Server-Side Haversine Math & IP Allowlist | Zero-cost physical boundary enforcement without paid map/geofencing APIs. |
| **Authentication** | Custom Session Cookies (`HttpOnly`, `Secure`, `SameSite=Lax`) + Node `crypto.scrypt` | Zero external auth dependencies; full control over admin sessions and attendance link tokens. |

---

## 3. Core User Roles & Functional Requirements

### 3.1 Admin Role
* **Bootstrap & Account Management:**
  * **First Admin Creation:** Created either via a CLI seed script (`npm run seed:admin`) reading initial credentials from `.env` or via a locked `/setup` route that is accessible **only** when the `admins` table is empty.
  * **Additional Admins:** Logged-in `SUPER_ADMIN` / `ADMIN` users can create, disable, or reset passwords for other admin accounts inside `/admin/admins`. Public self-registration does not exist.
* **Authentication:** Secure email/username + password login backed by salted `scrypt` password hashes and opaque database-backed session cookies.
* **Office Location & Geofence Configuration:** Configure office latitude, longitude, allowed radius (in meters), maximum acceptable GPS accuracy, and optional office public IP allowlist.
* **Employee Management:** Create, read, update, and soft-delete (`archived_at`) employee profiles (name, unique employee code, email/department, active status, optional remote/field exemption flag).
* **Biometric Face Enrollment:**
  * Capture 3–5 face samples per employee (front, slight left, slight right, neutral expression) via webcam during registration or profile editing.
  * Extract and store normalized numerical face embeddings (128D or 512D float arrays) plus optional quality metadata—avoid storing raw unencrypted face images unless explicitly required.
  * Ability to re-enroll or reset an employee's face data.
* **Shift Template Management:** Create, edit, and archive reusable work shifts (e.g., Morning `08:00–17:00`, Night `22:00–06:00` cross-midnight, Split shifts).
* **Shift Assignment:** Assign specific shift templates to employees for specific dates or date ranges (generating concrete shift instances).
* **Attendance Monitoring & Overrides:**
  * View real-time and historical attendance logs (filter by date, employee, shift, status, location distance, or anomaly flag).
  * Manually create, edit, or approve anomalous records (e.g., `MISSING_CLOCK_OUT`, GPS signal failure fallback, camera failure fallback, overtime approval).
* **Data Export:** Export filtered attendance and overtime reports as **CSV** (with CSV formula-injection protection).

### 3.2 Employee Role (Frictionless, Location-Verified Check-In)
* **Access via Specific Link:** Employees open a dedicated attendance URL without needing full admin passwords:
  * **Mode A — Shared Kiosk Link (`/check-in/kiosk?token=<KIOSK_TOKEN>`):** Used on a shared tablet/laptop at the workplace entrance. System performs **1:N** face matching against employees scheduled within the active time window.
  * **Mode B — Personal Employee Link (`/check-in/<EMPLOYEE_SIGNED_TOKEN>`):** Used on an employee's own phone. System performs **1:1** face matching against that specific employee's stored embeddings.
* **Mandatory Office Area Check (Geofencing):**
  * Before submitting a punch, the browser acquires high-accuracy GPS coordinates (`enableHighAccuracy: true`) and sends `{ latitude, longitude, accuracy_meters }` with the punch payload.
  * The server computes the distance to the configured office coordinates and **rejects the punch** if the employee is outside the allowed office radius (unless the employee is explicitly flagged `allow_offsite = true`).
* **Attendance Window Enforcement:**
  * Check-in opens **`1 hour` (`60 mins`) before** scheduled shift start.
  * Check-out closes **`3 hours` (`180 mins`) after** scheduled shift end.
* **Clear Feedback:** Immediate visual and audio confirmation showing matched employee name, shift name, punch type (`CLOCK IN` or `CLOCK OUT`), timestamp, verified distance from office, and any status notes (e.g., `On Time`, `Late by 12m`, `Overtime Recorded`).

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

### 4.2 Login & Middleware Session Flow
1. **Login (`POST` Astro Action `loginAdmin`):**
   * Normalize email, look up admin record, and verify password hash using timing-safe comparison (`crypto.timingSafeEqual`).
   * Apply basic rate limiting / failed-attempt delay to deter brute-force login attempts.
   * Generate a cryptographically random 32-byte session token (`crypto.randomBytes(32).toString('hex')`), store its SHA-256 hash in `admin_sessions` with `expires_at` (e.g., 7 days), and set an `HttpOnly`, `Secure`, `SameSite=Lax` cookie (`admin_session`).
2. **Route Protection (`src/middleware.ts`):**
   * Intercept all requests to `/admin/*` and `/api/export.csv`.
   * Hash the incoming `admin_session` cookie, validate against `admin_sessions` where `expires_at > now()`, attach `context.locals.admin`, and redirect invalid/expired sessions to `/login`.
3. **Managing Additional Admins (`/admin/admins`):**
   * Only admins with `role === 'SUPER_ADMIN'` can create new admin accounts, assign roles (`SUPER_ADMIN` vs. `ADMIN`), or revoke active sessions.

---

## 5. Office Geofencing & Location Verification (`src/lib/geo.ts`)

### 5.1 Distance Calculation (Haversine Formula)
Given office coordinates $(\phi_1, \lambda_1)$ and employee coordinates $(\phi_2, \lambda_2)$ in radians, with Earth radius $R = 6{,}371{,}000\text{ m}$:

$$a = \sin^2\left(\frac{\Delta\phi}{2}\right) + \cos(\phi_1)\cos(\phi_2)\sin^2\left(\frac{\Delta\lambda}{2}\right)$$

$$d = 2R \cdot \text{atan2}\left(\sqrt{a}, \sqrt{1 - a}\right)$$

### 5.2 Multi-Layer Location Validation Rules
When `GEOFENCE_ENABLED=true`, every self-service attendance punch must pass:
1. **Permission & Coordinate Presence:** If the employee denies browser location permissions or coordinates are missing/NaN, block the punch and instruct them to enable Location Services.
2. **GPS Accuracy Gate:** Reject readings where reported `accuracy_meters > MAX_GPS_ACCURACY_METERS` (default `100m`) to prevent coarse cell-tower/IP estimates from spoofing proximity or causing false rejections.
3. **Radius Boundary Check:**
   * Strict check: `distance_meters <= OFFICE_RADIUS_METERS` (e.g., `100m`).
   * Optional buffer mode (configurable): `distance_meters <= OFFICE_RADIUS_METERS + min(accuracy_meters, 30)` to account for indoor GPS drift near building walls.
4. **Optional Office Wi-Fi / IP Allowlist (`ALLOWED_IP_CIDRS`):**
   * If configured, verify that the request's client IP (`x-forwarded-for` / `x-real-ip` on Vercel) matches the office router's public IP/CIDR range—providing strong physical presence verification even when indoor GPS is weak.
5. **Audit Trail:** Store `clock_in_lat`, `clock_in_lng`, `clock_in_distance_m`, `clock_out_lat`, `clock_out_lng`, and `clock_out_distance_m` on `attendance_logs` so admins can audit location compliance.

---

## 6. Biometric Face Matching Pipeline (Zero-Cost Architecture)

### 6.1 Enrollment Flow (Admin Browser → Server)
1. Admin opens employee face registration modal and grants camera access.
2. Client-side model detects face bounding box, checks confidence score, verifies face size/centering, and extracts **3 to 5 embeddings** across slight angle variations.
3. Client sends the array of embeddings (JSON floats, ~2–10 KB) over HTTPS to an Astro Server Action (`enrollEmployeeFace`).
4. Server validates vector dimensions, normalizes vectors (L2 normalization), and stores them in `employee_face_embeddings`.

### 6.2 Verification Flow (Employee Browser → Server)
1. **Location & Liveness Gate (Client-Side):**
   * Acquire GPS position and verify preliminary client-side distance feedback so the employee immediately sees `"You are 35m from Office (Inside Zone)"` or `"Outside Office Area (420m away)"` before scanning.
   * Prompt a lightweight active liveness check using facial landmarks/blendshapes (e.g., natural eye blink or slight head yaw movement) to deter static photo-on-phone spoofing.
2. **Feature Extraction (Client-Side):**
   * Once liveness passes and face detection confidence exceeds threshold (e.g., `> 0.85`), extract a single normalized embedding vector.
3. **Server-Side Verification (`POST` Astro Action `submitAttendancePunch`):**
   * Server re-verifies location coordinates/IP, shift window, and face similarity (never trust client-only geofence or face match flags).
   * **1:1 Mode (Personal Link):** Compute cosine similarity $S(A, B) = \frac{A \cdot B}{\|A\|\|B\|}$ (or Euclidean distance $d(A, B) = \|A - B\|_2$) between the live vector and each of the employee's enrolled vectors. Take the best score.
   * **1:N Mode (Kiosk Link):** Narrow candidate pool to employees who have an active or open shift window at `now()`, compare against all candidate embeddings, and enforce **two rules**:
     1. **Threshold Rule:** Best match passes the strict similarity threshold (e.g., cosine similarity $\ge 0.65$ or Euclidean distance $\le 0.45$, calibrated to the chosen model).
     2. **Margin Rule (Collision Guard):** The gap between the best match and the second-best employee match must exceed a minimum margin (e.g., $\Delta \ge 0.08$) to prevent false positives between lookalikes.

---

## 7. Shift Scheduling & Attendance State Machine

### 7.1 Core Time Principles
* **Store in UTC, Evaluate in Business Timezone:** All database timestamps (`starts_at_utc`, `ends_at_utc`, `clock_in_at`, `clock_out_at`) are stored in **UTC**. Shift dates and reporting boundaries are computed using a single configured `BUSINESS_TIMEZONE` (e.g., `Asia/Jakarta`).
* **Concrete Shift Instances:** Never evaluate attendance directly against recurring shift templates. When an admin assigns a shift to an employee on `shift_date` (`YYYY-MM-DD`), materialize an `employee_shifts` row with exact `starts_at_utc` and `ends_at_utc` timestamps.

### 7.2 Attendance Lifecycle State Machine
Each `employee_shifts` instance tracks an attendance record through explicit states:

```text
[NOT_STARTED]
     │  (Valid face + geofence scan within [starts_at - 60m, ends_at])
     ▼
[CLOCKED_IN] ──── (No clock-out by ends_at + 180m) ───► [MISSING_CLOCK_OUT] (Flagged for Admin)
     │
     │  (Valid face + geofence scan within [clock_in_at + debounce, ends_at + 180m])
     ▼
[CLOCKED_OUT] (Completed; calculate worked minutes, lateness, and overtime)
```

---

## 8. Comprehensive Edge Cases & How the System Handles Them

| Category | Edge Case Scenario | System Resolution |
| :--- | :--- | :--- |
| **Location / Geofence** | **Outside Office Radius:** Employee tries to check in from home or commute (`distance > OFFICE_RADIUS_METERS`). | Server rejects punch with HTTP `403` / clear error (`"Outside office geofence (340m away; max 100m)"`) and logs rejected attempt if auditing is enabled. |
| **Location / GPS Drift** | **Indoor GPS Inaccuracy:** Employee is inside the office, but concrete walls cause GPS accuracy to drop to `250m` or drift `15m` outside boundary. | Enforce `MAX_GPS_ACCURACY_METERS` (prompting user to step near a window/connect to Wi-Fi) and optionally allow **Office Wi-Fi IP Allowlist** (`ALLOWED_IP_CIDRS`) to validate on-site presence when GPS is weak. |
| **Location / Field Staff** | **Off-Site / Field Employees:** Certain employees (e.g., field technicians or remote staff) are legitimately working outside the office. | Add `allow_offsite` boolean flag on `employees` (or per `employee_shifts`), bypassing the radius block while still recording their GPS coordinates for audit visibility. |
| **Multi-Shift Collisions** | **Back-to-Back / Overlapping Windows:** Shift A ends at `17:00` (window closes `20:00`) and Shift B starts at `18:00` (window opens `17:00`). Employee scans at `17:30`. | **Session-First Priority:** Always check if the employee currently has an `OPEN` (`CLOCKED_IN`) session before looking for a new shift to clock into. At `17:30`, the scan closes Shift A (`CLOCKED_OUT`). A subsequent scan (after debounce) opens Shift B (`CLOCKED_IN`). |
| **Overnight Shifts** | **Cross-Midnight Shift:** Shift starts `22:00` on Monday and ends `06:00` on Tuesday. | Anchor `shift_date` to Monday (`starts_at_utc` = Mon 22:00 local, `ends_at_utc` = Tue 06:00 local). Tuesday's `05:55` punch matches the Monday shift instance cleanly without date confusion. |
| **Forgotten Punches** | **Forgot to Clock Out Yesterday:** Employee clocks in Monday `08:00`, never clocks out, and scans Tuesday `07:45`. | Once Monday's `ends_at + 3h` passes, Monday's session is expired/flagged `MISSING_CLOCK_OUT` (via lazy evaluation on next scan or scheduled check). Tuesday's `07:45` scan starts a fresh `CLOCKED_IN` session for Tuesday. |
| **Double Scans** | **Accidental Double-Tap:** Network lags and employee scans twice within 15 seconds. | Enforce a configurable **punch debounce cooldown** (default `120 seconds`). Duplicate scans within the cooldown return `"Already recorded at HH:MM"` without flipping state to `CLOCKED_OUT`. |
| **Early / Late Punches** | **Clock-In 45 Mins Early:** Shift starts `09:00`, employee clocks in at `08:15` (valid inside 1h window). | Record `actual_clock_in = 08:15`, but compute regular payable start as `effective_start = max(actual_clock_in, scheduled_start)` unless early overtime is explicitly enabled. |
| **Lateness** | **Grace Period:** Shift starts `09:00`, grace period is `5 mins`, employee scans at `09:04` vs `09:12`. | `09:04` is marked `ON_TIME` (`late_minutes = 0`). `09:12` is marked `LATE` (`late_minutes = 12` or `7` depending on policy config). |
| **Data Integrity** | **Editing/Deleting Active Shifts or Employees:** Admin edits Shift A's hours next month or deletes a former employee. | Snapshot `scheduled_start_utc` and `scheduled_end_utc` onto `attendance_logs` at punch time. Use soft-deletes (`archived_at`) for employees and shift templates so historical reports never break. |
| **Hardware / Environment** | **Low Light, Glasses, or Broken Camera:** Face recognition fails repeatedly for a legitimate employee. | Show clear retry tips (lighting/angle) and provide an **Admin Manual Check-In / Override** interface where admins can log or approve punches with an audit note. |

---

## 9. Overtime Scheme (Configurable Policy Engine)

Store raw timestamps first and pass completed sessions through a pluggable `calculateOvertime()` module (`src/lib/overtime.ts`) supporting three configurable modes:

1. **`AUTO` (Automatic Post-Shift Overtime):**
   * Any minutes worked between `scheduled_end` and `actual_clock_out` (capped at `scheduled_end + 3h`) are recorded as `raw_overtime_minutes`.
   * Applies configurable **minimum threshold** (e.g., ignore `< 15 mins` incidental stay) and **rounding interval** (e.g., round down to nearest `15` or `30` mins).
2. **`PRE_APPROVED` (Scheduled/Approved Overtime Only):**
   * Overtime only accrues if the `employee_shifts` assignment has `allow_overtime = true` (with an optional `max_overtime_minutes` cap).
3. **`MANUAL_APPROVAL` (Pending Review):**
   * System calculates `raw_overtime_minutes` automatically, sets `overtime_status = 'PENDING'`, and counts `approved_overtime_minutes` toward payroll exports only after an admin approves it in the dashboard.

**Formula Summary (for completed `CLOCKED_OUT` logs):**

$$\text{Effective Start} = \max(\text{actual\_clock\_in}, \text{scheduled\_start})$$

$$\text{Effective Regular End} = \min(\text{actual\_clock\_out}, \text{scheduled\_end})$$

$$\text{Regular Minutes} = \max(0, \text{Effective Regular End} - \text{Effective Start})$$

$$\text{Raw Overtime Minutes} = \max(0, \text{actual\_clock\_out} - \text{scheduled\_end})$$

---

## 10. Database Schema (`src/db/schema.ts`)

Designed for PostgreSQL (Neon) or SQLite/LibSQL (Turso):

### 10.1 `admins`
* `id` (UUID / Text PK)
* `email` (Text, Unique, Not Null)
* `name` (Text, Not Null)
* `password_hash` (Text, Not Null — `salt:derivedKey` from `scrypt`)
* `role` (Enum: `SUPER_ADMIN`, `ADMIN`, Default `ADMIN`)
* `is_active` (Boolean, Default `true`)
* `created_at` (Timestamp UTC)

### 10.2 `admin_sessions`
* `id` (Text PK — SHA-256 hash of session token)
* `admin_id` (FK -> `admins.id`, Cascade Delete)
* `user_agent` (Text, Nullable)
* `expires_at` (Timestamp UTC)
* `created_at` (Timestamp UTC)

### 10.3 `office_settings` (Optional DB Override for Env Config)
* `id` (Integer PK, Singleton `1`)
* `office_name` (Text, Default `'Main Office'`)
* `latitude` (Real, Nullable)
* `longitude` (Real, Nullable)
* `radius_meters` (Integer, Default `100`)
* `max_gps_accuracy_meters` (Integer, Default `100`)
* `geofence_enabled` (Boolean, Default `true`)
* `updated_at` (Timestamp UTC)

### 10.4 `employees`
* `id` (UUID / Text PK)
* `employee_code` (Text, Unique, Not Null — e.g., `EMP-001`)
* `full_name` (Text, Not Null)
* `department` (Text, Nullable)
* `personal_token` (Text, Unique — secret token for personal check-in URL)
* `allow_offsite` (Boolean, Default `false` — exempts field/remote staff from office geofence)
* `is_active` (Boolean, Default `true`)
* `archived_at` (Timestamp UTC, Nullable)
* `created_at` (Timestamp UTC)

### 10.5 `employee_face_embeddings`
* `id` (UUID / Text PK)
* `employee_id` (FK -> `employees.id`, Cascade Delete)
* `embedding` (JSONB / Text JSON array of floats)
* `model_version` (Text, Not Null — prevents comparing vectors from incompatible models)
* `sample_label` (Text — e.g., `front`, `left`, `right`)
* `created_at` (Timestamp UTC)

### 10.6 `shifts` (Reusable Templates)
* `id` (UUID / Text PK)
* `name` (Text, Not Null — e.g., `Morning Shift`)
* `start_time` (Text, Not Null — `HH:MM` in 24h business timezone)
* `end_time` (Text, Not Null — `HH:MM` in 24h business timezone)
* `crosses_midnight` (Boolean, Default `false`)
* `grace_late_minutes` (Integer, Default `5`)
* `archived_at` (Timestamp UTC, Nullable)

### 10.7 `employee_shifts` (Assigned Shift Instances)
* `id` (UUID / Text PK)
* `employee_id` (FK -> `employees.id`)
* `shift_id` (FK -> `shifts.id`)
* `shift_date` (Text `YYYY-MM-DD` in business timezone)
* `starts_at_utc` (Timestamp UTC, Not Null)
* `ends_at_utc` (Timestamp UTC, Not Null)
* `allow_overtime` (Boolean, Default `true`)
* `max_overtime_minutes` (Integer, Default `180`)
* *Unique Constraint:* `(employee_id, shift_id, shift_date)`

### 10.8 `attendance_logs`
* `id` (UUID / Text PK)
* `employee_id` (FK -> `employees.id`)
* `employee_shift_id` (FK -> `employee_shifts.id`, Unique)
* `scheduled_start_utc` (Timestamp UTC — snapshotted at creation)
* `scheduled_end_utc` (Timestamp UTC — snapshotted at creation)
* `clock_in_at` (Timestamp UTC, Nullable)
* `clock_in_lat` (Real, Nullable)
* `clock_in_lng` (Real, Nullable)
* `clock_in_distance_m` (Real, Nullable)
* `clock_out_at` (Timestamp UTC, Nullable)
* `clock_out_lat` (Real, Nullable)
* `clock_out_lng` (Real, Nullable)
* `clock_out_distance_m` (Real, Nullable)
* `status` (Enum: `CLOCKED_IN`, `CLOCKED_OUT`, `MISSING_CLOCK_OUT`, `EXCUSED`)
* `punctuality` (Enum: `ON_TIME`, `LATE`, `EARLY`)
* `late_minutes` (Integer, Default `0`)
* `regular_minutes` (Integer, Default `0`)
* `raw_overtime_minutes` (Integer, Default `0`)
* `approved_overtime_minutes` (Integer, Default `0`)
* `overtime_status` (Enum: `NONE`, `PENDING`, `APPROVED`, `REJECTED`)
* `match_confidence` (Real, Nullable)
* `punch_source` (Enum: `FACE_KIOSK`, `FACE_PERSONAL`, `ADMIN_MANUAL`)
* `admin_note` (Text, Nullable)
* `created_at` (Timestamp UTC)
* `updated_at` (Timestamp UTC)

### 10.9 `audit_logs`
* `id` (UUID / Text PK)
* `actor_admin_id` (FK -> `admins.id`, Nullable)
* `action` (Text — e.g., `BOOTSTRAP_ADMIN`, `CREATE_ADMIN`, `UPDATE_GEOFENCE`, `ENROLL_FACE`, `DELETE_FACE`, `OVERRIDE_ATTENDANCE`, `EXPORT_CSV`)
* `target_type` (Text)
* `target_id` (Text)
* `metadata` (JSONB / Text)
* `created_at` (Timestamp UTC)

---

## 11. Repository Architecture (`src/` Layout)

```text
├── public/
│   └── models/                  # Self-hosted face detection & recognition model weights
├── src/
│   ├── actions/                 # Type-safe Astro Server Actions
│   │   ├── auth.ts              # First-admin setup, admin login/logout, create admin
│   │   ├── settings.ts          # Office geofence coordinates & radius configuration
│   │   ├── employees.ts         # Employee CRUD & face embedding enrollment
│   │   ├── shifts.ts            # Shift templates & employee shift assignments
│   │   └── attendance.ts        # Geofenced face punch submission & admin overrides
│   ├── components/
│   │   ├── ui/                  # Reusable Astro/Tailwind UI primitives
│   │   └── islands/             # Client-side interactive islands
│   │       ├── FaceEnrollModal.tsx    # Multi-angle webcam capture & embedding extractor
│   │       └── AttendanceScanner.tsx  # GPS geofence check, live camera, liveness & punch UI
│   ├── db/
│   │   ├── index.ts             # Serverless DB connection setup
│   │   ├── schema.ts            # Drizzle ORM table definitions
│   │   └── seed.ts              # CLI bootstrap script for first SUPER_ADMIN & sample shifts
│   ├── lib/
│   │   ├── auth.ts              # scrypt password hashing, session cookies, token validation
│   │   ├── geo.ts               # Haversine distance, GPS accuracy check, IP CIDR allowlist
│   │   ├── face.ts              # Cosine similarity / Euclidean distance & threshold checks
│   │   ├── shifts.ts            # Timezone conversion, window math, session state resolver
│   │   ├── overtime.ts          # Pluggable overtime calculation strategies
│   │   └── csv.ts               # Safe CSV generator with formula-injection escaping
│   ├── middleware.ts            # Protects /admin/* routes, locks /setup, checks punch tokens
│   └── pages/
│       ├── index.astro          # Landing / portal selector
│       ├── setup.astro          # One-time first admin creation (auto-locks once admin exists)
│       ├── login.astro          # Admin login page
│       ├── check-in/
│       │   ├── kiosk.astro      # Shared kiosk scanner (?token=...)
│       │   └── [token].astro    # Personal employee scanner
│       ├── admin/
│       │   ├── index.astro      # Daily attendance dashboard & quick stats
│       │   ├── employees.astro  # Employee list, add/edit, face enrollment, offsite toggle
│       │   ├── shifts.astro     # Shift templates & calendar/bulk shift assignment
│       │   ├── logs.astro       # Full attendance logs, distance audit, overtime approval
│       │   ├── admins.astro     # Manage admin accounts (SUPER_ADMIN only)
│       │   └── settings.astro   # Configure office GPS coordinates, radius & IP allowlist
│       └── api/
│           └── export.csv.ts    # Authenticated CSV download endpoint
├── .env.example
├── astro.config.mjs             # Configured with output: 'server' and @astrojs/vercel
└── package.json
```

---

## 12. Environment Configuration (`.env.example`)

```env
# Database (Neon Postgres or Turso LibSQL)
DATABASE_URL="postgresql://user:password@host/dbname?sslmode=require"

# Security & Sessions
SESSION_SECRET="replace-with-32-byte-random-hex-string"
KIOSK_ACCESS_TOKEN="replace-with-long-random-kiosk-token"

# Initial Admin Bootstrap (Used by `npm run db:seed`)
INITIAL_ADMIN_EMAIL="admin@example.com"
INITIAL_ADMIN_NAME="System Admin"
INITIAL_ADMIN_PASSWORD="ChangeMeImmediately123!"

# Business & Shift Rules
BUSINESS_TIMEZONE="Asia/Jakarta"
CHECKIN_EARLY_WINDOW_MINUTES=60
CHECKOUT_LATE_WINDOW_MINUTES=180
PUNCH_DEBOUNCE_SECONDS=120

# Office Geofencing & Location Verification
GEOFENCE_ENABLED="true"
OFFICE_LATITUDE="-6.9175"
OFFICE_LONGITUDE="107.6191"
OFFICE_RADIUS_METERS=100
MAX_GPS_ACCURACY_METERS=100
ALLOWED_IP_CIDRS=""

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

## 13. Security, Privacy & Open-Source Best Practices

* **Admin Account Protection:**
  * Never expose an open registration route; enforce empty-table lock on `/setup` and `SUPER_ADMIN` role checks on `/admin/admins`.
  * Hash all passwords with per-user random salts via Node `crypto.scrypt` and store only hashed session tokens in `admin_sessions`.
* **Geofence Integrity:**
  * Always validate GPS coordinates and IP allowlists **server-side** inside the punch action—never rely solely on client-side UI locks, which can be bypassed via devtools.
  * Note in user documentation that HTTPS (provided automatically by Vercel) is required for browsers to expose `navigator.geolocation` and `navigator.mediaDevices.getUserMedia`.
* **Biometric Privacy Compliance:**
  * Store mathematical embeddings rather than raw facial photographs.
  * Provide a one-click **"Delete Face Data"** action for admins when an employee leaves or revokes consent.
  * Log all admin access to biometric enrollment, geofence changes, and CSV exports in `audit_logs`.
* **Vercel Serverless Guardrails:**
  * Keep `@astrojs/vercel` up to date.
  * Never write files to local disk at runtime (Vercel filesystem is ephemeral/read-only in production).
  * Host ML model weights in `public/models/` (or a pinned GitHub Release/CDN with Subresource Integrity) so client browsers cache them cleanly without invoking serverless functions.
* **CSV Export Safety:**
  * Prefix any exported string field starting with `=`, `+`, `-`, `@`, `\t`, or `\r` with a single quote (`'`) to prevent spreadsheet formula injection attacks.
* **Open-Source Documentation (`README.md`):**
  * Include a 5-minute quickstart (`npm install`, `.env` setup, `npm run db:push`, `npm run db:seed`, `npm run dev`).
  * Document Vercel Hobby plan non-commercial usage terms so commercial adopters know when to upgrade or self-host (e.g., Docker/Node).
  * Provide an MIT or Apache-2.0 `LICENSE` file.

---

## 14. Phased Implementation Roadmap

### Phase 1: Foundation, Admin Auth & Shift Engine (Core MVP)
* [ ] Initialize Astro project with Tailwind CSS, Drizzle ORM, and `@astrojs/vercel`.
* [ ] Implement database schema (`admins`, `admin_sessions`, `office_settings`, `employees`, `shifts`, `employee_shifts`, `attendance_logs`, `audit_logs`).
* [ ] Build first-admin bootstrap (`db/seed.ts` CLI script + auto-locking `/setup` page) and session-based admin authentication (`login.astro`, middleware route protection, `/admin/admins`).
* [ ] Build Admin CRUD for **Employees** and **Shift Templates**, plus **Shift Assignment** (converting local shift dates/times into UTC timestamps).
* [ ] Implement the core punch state machine (`lib/shifts.ts`) with `[start - 1h, end + 3h]` enforcement, debounce cooldown, and `MISSING_CLOCK_OUT` handling.

### Phase 2: Office Geofencing & Biometric Face Pipeline
* [ ] Implement `lib/geo.ts` (Haversine distance calculation, GPS accuracy check, optional IP CIDR allowlist) and `/admin/settings` UI for configuring office coordinates and radius.
* [ ] Bundle lightweight browser face detection + embedding model in `public/models/`.
* [ ] Build `FaceEnrollModal` island for capturing 3–5 multi-angle face embeddings per employee.
* [ ] Implement `lib/face.ts` (vector normalization, cosine similarity, threshold + second-best margin checks).
* [ ] Build `AttendanceScanner` island combining GPS geofence verification, active liveness prompt (blink/head turn), and face capture on `/check-in/kiosk` and `/check-in/[token]`.

### Phase 3: Overtime, Overrides & CSV Export
* [ ] Implement pluggable `lib/overtime.ts` (`AUTO`, `PRE_APPROVED`, `MANUAL_APPROVAL`).
* [ ] Build Admin Attendance Logs page with filters, distance audit display, anomaly highlights (`MISSING_CLOCK_OUT`, `LATE`), overtime approval buttons, and manual punch override modal.
* [ ] Build `/api/export.csv` endpoint with date-range filtering and formula-injection sanitization.

### Phase 4: Hardening & Open-Source Release
* [ ] Add unit tests (Vitest) covering Haversine geofence edge cases, overnight shifts, overlapping windows, forgotten clock-outs, debounce, and overtime rounding.
* [ ] Write complete `README.md`, `.env.example`, and `CONTRIBUTING.md`, and verify one-click Vercel deployment.