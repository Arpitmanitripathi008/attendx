# AttendX — Code Explanation & Viva Preparation Guide

This document explains how every core requirement of **AttendX** is implemented in the codebase, citing the exact files and functions so you can easily explain and defend the project during your B.Tech viva.

---

## 1. Login and Authentication
- **Backend files**: `backend/controllers/authController.js` (`login`, `getMe`, `logout`), `backend/middleware/sessionStore.js` (`SqliteSessionStore`), `backend/middleware/auth.js` (`requireAuth`).
- **Frontend files**: `frontend/login.html`, `frontend/js/auth.js` (`initLoginPage`, `requirePageAuth`).
- **How it works**:
  1. When a user submits the login form, `initLoginPage()` sends `POST /api/auth/login` with `{ email, password }`.
  2. `login()` looks up the user in the `users` table, verifies `account_status === 'ACTIVE'`, and checks the password against `password_hash` using `bcrypt.compare()`.
  3. On success, `req.session.regenerate()` creates a fresh session ID (preventing session fixation) and stores `userId` and `role` in SQLite (`http_sessions` table via `SqliteSessionStore`), setting an `httpOnly` cookie (`attendx.sid`).
  4. `getMe()` returns the authenticated user and profile (`student` or `professor`), never exposing `password_hash`.

## 2. Role-Based Dashboards & Access Control
- **Backend files**: `backend/middleware/auth.js` (`requireAuth`, `requireRole`), `backend/routes/studentRoutes.js`, `backend/routes/professorRoutes.js`, `backend/routes/adminRoutes.js`.
- **Frontend files**: `frontend/js/auth.js` (`requirePageAuth`).
- **How it works**:
  - Every API router mounts `router.use(requireAuth, requireRole('...'))`. Even if a user manually visits `/professor/dashboard.html` or calls `/api/professor/sessions`, `requireAuth` checks the server-side session and `requireRole` returns `403 Forbidden` if the role does not match.
  - On the frontend, `requirePageAuth('STUDENT' | 'PROFESSOR' | 'ADMIN')` queries `/api/auth/me` on page load and redirects unauthorized visitors back to `/login.html` or their own role home.

## 3. Dynamic QR Generation
- **Backend files**: `backend/controllers/professorController.js` (`startSession`, `issueSessionQrToken`), `backend/utils/tokenUtils.js` (`generateRawToken`, `hashToken`, `generateQrDataUrl`).
- **How it works**:
  1. `startSession()` first calls `verifyProfessorAssignment()` to confirm the professor is assigned to the selected subject in `teaching_assignments`.
  2. It inserts an `ACTIVE` row into `attendance_sessions` with a server-generated `started_at` timestamp.
  3. `issueSessionQrToken()` generates 24 cryptographically random bytes (`crypto.randomBytes(24).toString('base64url')`), hashes them with SHA-256 (`hashToken`), and stores only `token_hash` and `expires_at` (`now + 25s`) in `qr_tokens`.
  4. `generateQrDataUrl()` encodes an attendance URL containing the raw token (`/student/scan.html?token=...`) into a PNG data URL using the `qrcode` package. No passwords or personal student details are ever placed in the QR code.

## 4. QR Refresh and Expiry
- **Backend files**: `backend/controllers/professorController.js` (`refreshSessionQr`, `closeSession`).
- **Frontend files**: `frontend/professor/live-session.html`, `frontend/js/qr-session.js` (`initLiveSessionPage`, `refreshQr`).
- **How it works**:
  - `qr-session.js` sets a `setInterval` every 20 seconds (`refreshSeconds`) to call `POST /api/professor/sessions/:sessionId/refresh-qr`.
  - Inside a SQLite transaction, `issueSessionQrToken()` marks any prior `ACTIVE` tokens for that session as `INACTIVE` and inserts a new token with a new `expires_at`.
  - When the professor clicks **End Session**, `closeSession()` updates `attendance_sessions.status` to `'CLOSED'`, records `ended_at`, and marks all `qr_tokens` for that session `INACTIVE`.
  - The browser countdown bar is only a visual aid; the backend clock (`Date.now()`) is the final authority.

## 5. QR Scanning
- **Frontend files**: `frontend/student/scan.html`, `frontend/js/qr-scanner.js` (`initScanPage`, `startCamera`, `submitToken`).
- **How it works**:
  - `startCamera()` uses `Html5Qrcode` (`node_modules/html5-qrcode`) to request rear-camera permission and display the preview inside `#qr-reader`.
  - A boolean `isSubmitting` lock prevents duplicate simultaneous API calls while a request is in flight.
  - Specific error handling guides the student for camera permission denials, insecure HTTP contexts, expired tokens, closed sessions, unenrolled subjects, duplicates, and network failures.

## 6. Backend Attendance Validation
- **Backend files**: `backend/controllers/studentController.js` (`scanQrAttendance`), `backend/utils/tokenUtils.js` (`extractTokenFromScan`).
- **How it works** (8-step validation):
  1. `requireAuth` + `requireRole('STUDENT')` identifies `req.user.student.student_id` from the server session.
  2. `extractTokenFromScan()` extracts the token whether scanned as a URL or raw string.
  3. `hashToken()` hashes it and looks up `qr_tokens` joined with `attendance_sessions` (`400 INVALID_QR` if missing).
  4. Checks `session_status === 'ACTIVE'` (`409 SESSION_CLOSED` if closed).
  5. Checks `token_status === 'ACTIVE'` and `Date.now() <= expires_at` (`410 TOKEN_EXPIRED` if expired).
  6. Checks `enrollments` for `(student_id, subject_id)` (`403 NOT_ENROLLED` if not enrolled).
  7. Inside `db.transaction()`, checks for an existing `attendance` row (`409 DUPLICATE_ATTENDANCE` if already `PRESENT`).
  8. Inserts `(session_id, student_id, marked_at, 'PRESENT', 'QR')` and returns `201 Created`.

## 7. Duplicate Attendance Prevention
- **Database file**: `backend/database/schema.sql` (`UNIQUE (session_id, student_id)` on `attendance`).
- **Backend file**: `backend/controllers/studentController.js` (`scanQrAttendance`).
- **How it works**:
  - Even if two requests from the same student arrive at the exact same millisecond, SQLite's `UNIQUE (session_id, student_id)` constraint allows only one row to succeed. The transaction catches `SQLITE_CONSTRAINT_UNIQUE` and returns `409 DUPLICATE_ATTENDANCE`.

## 8. Attendance Percentage Calculation
- **Backend file**: `backend/utils/attendanceUtils.js` (`calculateAttendanceMetrics`), `backend/controllers/studentController.js` (`getStudentSubjectSummaries`).
- **How it works**:
  - Denominator `C` counts only finalized (`status = 'CLOSED'`) sessions for the subject.
  - Numerator `A` counts sessions whose effective status in `attendance` is `'PRESENT'` (whether `method = 'QR'` or `method = 'MANUAL_CORRECTION'`).
  - If `C === 0`, `percentage` is `null` and `percentageText` is `'N/A'` (preventing division by zero). Otherwise `(A / C) * 100` rounded to 2 decimals.

## 9. 75% Attendance Calculator
- **Backend file**: `backend/utils/attendanceUtils.js` (`calculateAttendanceMetrics`).
- **Frontend files**: `frontend/js/utilities.js` (`compute75Simulator`), `frontend/student/attendance.html`, `frontend/js/student.js`.
- **How it works**:
  - Required consecutive future classes to reach 75%: `max(0, ceil((0.75 * C - A) / 0.25))` — implemented with exact integers `Math.max(0, 3 * C - 4 * A)` to avoid floating-point rounding bugs.
  - When already at or above 75%, consecutive classes that can be missed without falling below 75%: `Math.floor((4 * A - 3 * C) / 3)`.

## 10. Manual Attendance Correction
- **Backend file**: `backend/controllers/professorController.js` (`submitManualCorrection`).
- **Frontend files**: `frontend/professor/roster.html`, `frontend/js/professor.js` (`initRosterPage`).
- **How it works**:
  - `professorId` is taken strictly from `req.user.professor.professor_id` (any forged ID in the request body is ignored).
  - Validates non-empty `reason` (`400 REASON_REQUIRED`), verifies professor teaching assignment (`403 SUBJECT_NOT_ASSIGNED`), and verifies student enrollment (`403 STUDENT_NOT_ENROLLED`).
  - Inside a single `db.transaction()`: confirms the student is not already `PRESENT` (`409 ALREADY_PRESENT`), updates an existing `ABSENT` row or inserts one `PRESENT` row (`method = 'MANUAL_CORRECTION'`), and inserts an audit log row. If either write fails, both roll back atomically.

## 11. Correction Audit Logging
- **Database file**: `backend/database/schema.sql` (`attendance_correction_log` + `prevent_correction_log_update` and `prevent_correction_log_delete` triggers).
- **How it works**:
  - Stores `correction_id`, `attendance_id`, `professor_id`, `student_id`, `subject_id`, `session_id`, `previous_status` (`ABSENT`), `updated_status` (`PRESENT`), `reason`, and server timestamp `corrected_at`.
  - Database triggers explicitly abort any `UPDATE` or `DELETE` on `attendance_correction_log`, making the audit trail append-only and tamper-resistant.

## 12. Administrator Dispute Review
- **Backend file**: `backend/controllers/adminController.js` (`listCorrectionAudit`, `getDisputeDetail`, `submitDisputeReview`).
- **Frontend files**: `frontend/admin/correction-audit.html`, `frontend/admin/dispute-reviews.html`, `frontend/js/admin.js`.
- **How it works**:
  - Administrators inspect corrections across subjects via `/api/admin/correction-audit` with filters.
  - When reviewing an exceptional dispute, `submitDisputeReview()` appends a row to the separate `correction_review_log` table (`decision`: `ACCEPTED`, `REJECTED`, or `FURTHER_REVIEW_REQUIRED`; mandatory `review_note`; server `admin_id` and `reviewed_at`). The original record in `attendance_correction_log` is preserved untouched.

## 13. Database Relationships
- **Schema file**: `backend/database/schema.sql` with `PRAGMA foreign_keys = ON`.
- **Relationships**:
  - `users` `1 ── 0..1` `students` and `users` `1 ── 0..1` `professors`
  - `students` `M ── M` `subjects` via `enrollments` (`UNIQUE(student_id, subject_id)`)
  - `professors` `M ── M` `subjects` via `teaching_assignments` (`UNIQUE(professor_id, subject_id)`)
  - `subjects` `1 ── M` `attendance_sessions` `1 ── M` `qr_tokens`
  - `attendance_sessions` `1 ── M` `attendance` `M ── 1` `students` (`UNIQUE(session_id, student_id)`)
  - `attendance` `1 ── M` `attendance_correction_log` `1 ── 0..M` `correction_review_log`

## 14. Frontend-Backend Communication
- **Frontend file**: `frontend/js/api.js` (`window.AttendXApi`).
- **How it works**:
  - All pages use vanilla JavaScript `fetch()` with `credentials: 'same-origin'` so the `attendx.sid` session cookie is automatically sent to `/api/*` endpoints.
  - The Express backend serves both the REST APIs (`/api/...`) and the static frontend files (`frontend/`), eliminating cross-origin issues.
