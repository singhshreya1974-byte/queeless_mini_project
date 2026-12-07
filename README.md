# QueueLess — Pre-Visit AI Clinic Platform for Indian Hospitals

QueueLess cuts hospital waiting room queues by capturing structured patient history, uploaded prior lab reports (OCR), and urgent red-flag alerts **before** the patient arrives at the clinic.

> **Clinical Safety Disclaimer:** QueueLess AI never diagnoses or prescribes. It only collects pre-visit information and suggests possible pre-visit prep tests worded as *"Your doctor may ask for these tests"*. All clinical decisions, prescriptions, and triage actions belong strictly to licensed physicians.

---

## Architecture

```
  [Patient PWA (EN/HI/Hinglish)]   [Doctor Console (2FA)]   [Hospital / Super Admin]
                 \                           |                          /
                  +------------------ HTTPS / REST + STOMP WS ---------+
                                             |
                                      [Nginx / Vite]
                                             |
                   +-------------------------v-------------------------+
                   |         Spring Boot 3 (Java 17, Security 6)       |
                   |  CORS -> RateLimitFilter (Redis) -> JwtAuthFilter |
                   |  @PreAuthorize (VisitSecurity) -> AuditService    |
                   +--------+--------------------+--------------------+
                            |                    |                    |
                     [PostgreSQL 16]         [Redis 7]        [Claude API / Mock]
                    (Flyway V1 + V2)     (OTP + Rate Limit)   [Tess4J OCR / OpenPDF]
```

---

## Quick Start (Docker Compose)

1. Copy environment template and adjust secrets if desired:
   ```bash
   cp .env.example .env
   ```
2. Start all services (`postgres`, `redis`, `mailhog`, `backend`, `frontend`):
   ```bash
   docker compose up --build
   ```
3. Access the apps:
   - **Frontend PWA**: http://localhost:3000 (or http://localhost:5173 in standalone dev)
   - **Backend API & Swagger (dev profile)**: http://localhost:8080/swagger-ui.html
   - **MailHog (2FA & Prescription Email Inspector)**: http://localhost:8025

### Standalone Preview Server (without Docker)
If running outside Docker (e.g., Node preview environment):
```bash
npm install
npm run dev   # Launches Express + Vite + STOMP WS on http://localhost:3000
```
And for the Spring Boot backend tests (uses H2 PostgreSQL compatibility mode):
```bash
mvn -B -f backend/pom.xml test
```

---

## Seeded Demo Credentials

All seeded staff accounts use password **`QueueLess@2026`** (stored as BCrypt strength 12).
In `dev` profile, OTP codes are printed to backend logs, delivered to MailHog (`http://localhost:8025`), and returned in the `X-Dev-Otp` response header for seamless demoing.

| Role | Identifier | Credential | Scope |
| :--- | :--- | :--- | :--- |
| **Patient** | `+919876543210` | 6-digit OTP | Rahul Sharma (Penicillin allergy, Type 2 Diabetes) |
| **Patient 2** | `+919811223344` | 6-digit OTP | Ananya Gupta (Waiting in Dr. Patel's queue) |
| **Doctor (Cardiology)** | `dr.patel@queueless.in` | `QueueLess@2026` + Email OTP | Apex Care Hospital, Bengaluru |
| **Doctor (General Med)** | `dr.sharma@queueless.in` | `QueueLess@2026` + Email OTP | Apex Care Hospital, Bengaluru |
| **Doctor (Pending Approval)** | `dr.pending@queueless.in` | `QueueLess@2026` | Dr. Rohan Kapoor (cannot log in until approved) |
| **Hospital Admin (BLR)** | `admin.blr@queueless.in` | `QueueLess@2026` | Apex Care Multispeciality Hospital |
| **Hospital Admin (Pune)** | `admin.pune@queueless.in` | `QueueLess@2026` | Sahyadri Metro Health Center |
| **Super Admin** | `superadmin@queueless.in` | `QueueLess@2026` | Creates hospitals & hospital admins |

---

## Switching from Mock AI to Real Claude API

By default, `.env.example` sets `LLM_MOCK_MODE=true` so the entire application runs and demos cleanly with zero external API keys.

To enable the real Anthropic Claude API:
1. Obtain an Anthropic API key (`sk-ant-...`).
2. Update `.env`:
   ```env
   LLM_MOCK_MODE=false
   CLAUDE_API_KEY=sk-ant-api03-your-key-here
   CLAUDE_MODEL=claude-3-5-sonnet-20241022
   ```
3. Restart the backend (`docker compose up -d --build backend`).

---

## Security & Rate Limiting Highlights

- **Stateless JWT + DB Re-Validation**: 15-minute access tokens kept in JS memory only (`never localStorage`); `JwtAuthFilter` re-loads user & doctor status from PostgreSQL on every request so admin suspension takes effect immediately.
- **Rotating Refresh Tokens (`HttpOnly` Cookie)**: 32-byte random tokens stored as SHA-256 hashes in `refresh_tokens`. Reuse of a revoked token automatically revokes **all** sessions for that user.
- **Ownership Enforcement**: `VisitSecurity` inside `@PreAuthorize` guarantees patients access only their own visits/reports/prescriptions and doctors access only their own visits; unauthorized cross-tenant lookups return `404`.
- **Same-Hospital Doctor Lifecycle**: Doctors register as `PENDING`, can only be approved/suspended by a `HOSPITAL_ADMIN` of the **same** hospital (or `SUPER_ADMIN`), and login requires password + 2FA email OTP.
- **Redis Rate Limiting (Fail-Closed on Auth/OTP)**:
  - Patient `send-otp`: 3/hour per phone, 10/hour per IP
  - Patient & Doctor `verify-otp`: 5 attempts / 10 min (reset on success)
  - Doctor & Admin `login`: 5 attempts / 15 min per IP
  - AI interview messages: 5/min and 40/hour per user (15-turn cap, `max_tokens` enforced)
  - Lab report uploads: 10/hour per user (10 MB max, magic-byte MIME validation)
  - Global API: 100/min per IP — all HTTP `429` events emit `Retry-After` and write to `audit_logs`.

---

## Core API Endpoints

### Auth & Discovery
- `POST /api/auth/patient/send-otp` & `POST /api/auth/patient/verify-otp`
- `POST /api/auth/doctor/register`, `POST /api/auth/doctor/login`, `POST /api/auth/doctor/verify-otp`
- `POST /api/auth/admin/login`, `POST /api/auth/refresh`, `POST /api/auth/logout`, `GET /api/auth/me`
- `GET /api/hospitals`, `GET /api/hospitals/{hospitalId}/doctors`

### Patient (`/api/patient/**`, Role: `PATIENT`)
- `POST /api/patient/consent`, `GET/PUT /api/patient/profile`
- `POST /api/patient/visits`, `GET /api/patient/visits/{visitId}`, `GET /api/patient/visits/{visitId}/queue`
- `POST /api/patient/visits/{visitId}/interview` (adaptive EN/HI/Hinglish chat + RedFlagEngine)
- `POST /api/patient/visits/{visitId}/reports` (PDF/JPG/PNG magic-byte validated + OCR)
- `GET /api/patient/visits/{visitId}/prescription/pdf`
- `GET /api/patient/timeline`, `GET /api/patient/reminders`, `POST /api/patient/reminders/{id}/feedback`
- `GET /api/patient/export`, `DELETE /api/patient/account` (India DPDP Act rights)

### Doctor (`/api/doctor/**`, Role: `DOCTOR`)
- `GET /api/doctor/queue`, `GET /api/doctor/stats`
- `POST /api/doctor/visits/{visitId}/{start|done|no-show|emergency}`
- `PUT /api/doctor/visits/{visitId}/summary`, `GET /api/doctor/visits/{visitId}/reports`
- `POST /api/doctor/visits/{visitId}/prescription`, `GET /api/doctor/visits/{visitId}/prescription/pdf`

### Admin (`/api/admin/**`, Role: `HOSPITAL_ADMIN` / `SUPER_ADMIN`)
- `GET /api/admin/doctors`, `POST /api/admin/doctors/{id}/{approve|reject|suspend}`
- `PUT /api/admin/doctors/{id}/schedule`, `POST /api/admin/visits/{visitId}/check-in`
- `GET /api/admin/analytics`, `GET /api/admin/audit-logs`
- `POST /api/admin/hospitals`, `POST /api/admin/hospital-admins` (`SUPER_ADMIN` only)

### Live WebSocket (STOMP at `/ws`)
- Requires valid JWT on STOMP `CONNECT` (`Authorization: Bearer <token>`).
- Subscriptions validated per user: `/topic/patient/{patientId}/queue`, `/topic/doctor/{doctorId}/queue`, `/topic/doctor/{doctorId}/alerts`, `/topic/hospital/{hospitalId}/alerts`.

---

## 2-Minute Live Demo Script

1. Open **Split-Screen Live Demo (`/demo`)** and click **Start Live Demo Session** (logs in Rahul Sharma via OTP, accepts DPDP consent, books Dr. Kavita Patel in Cardiology).
2. Send a normal Hinglish message (`2 din se halka bukhar aur gala kharab hai`) and watch the live structured one-page summary update on the right.
3. Click **+ Upload Sample Lab PDF** to trigger OCR extraction and see abnormal Fasting Glucose & LDL values flagged automatically.
4. Click the red Hinglish quick reply (`Mujhe seene mein tez dard ho raha hai aur paseena aa raha hai`) to trigger the `RedFlagEngine`: patient UI flashes the Emergency Desk alert while Dr. Patel's queue pins Token at #1 (`PINNED EMERGENCY`).
5. Click **Run Security Checks** at the bottom of `/demo` to verify live HTTP `401` (no JWT), `403` (patient JWT on doctor route), and `429` (`Retry-After` on 4th OTP attempt).
6. Visit **Doctor (`/doctor`)** (`dr.patel@queueless.in` / `QueueLess@2026` + 2FA OTP), test allergy advisory by prescribing Amoxicillin to Rahul (Penicillin-allergic), generate & download the OpenPDF prescription, and switch to **Admin (`/admin`)** (`admin.blr@queueless.in` / `QueueLess@2026`) to inspect analytics, QR check-in, doctor approval, and immutable audit logs.

---

## Known Limitations (Hackathon / Dev Mode)

- **SMS & Email Delivery**: Uses `MockSmsClient` (prints OTP to logs and exposes `X-Dev-Otp` only in `dev` profile) and MailHog SMTP (`localhost:1025`). Twilio/MSG91 implementations are included and activate when credentials and `SMS_PROVIDER` are configured.
- **OCR in Mock / Containerless Mode**: Full Tess4J Tesseract OCR runs in the Spring Boot Docker container (`tesseract-ocr` + `eng` data); when `LLM_MOCK_MODE=true` or Tesseract data is absent, the deterministic lab parser/mock extractor handles standard biomarker extraction.
- **Sandbox Preview Server**: Because Docker cannot run inside container-sandboxed environments lacking a Docker daemon, `server.ts` provides a faithful Express + STOMP + PDFKit mirror on port `3000` for instant UI verification alongside the full Spring Boot + Flyway + PostgreSQL + Redis codebase in `/backend`.
