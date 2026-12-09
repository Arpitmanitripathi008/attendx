# AttendX — Dynamic QR Code-Based Smart Attendance System

**AttendX** is a browser-based, mobile-first classroom attendance management system built as a B.Tech 2nd-Year CSE Mini Project at **Dr. Ambedkar Institute of Technology for Divyangjan (AITD), Kanpur**.

It automates classroom attendance using **professor-controlled dynamic QR codes** that refresh periodically (default: every 20 seconds), enforces server-side validation and duplicate prevention, provides a **75% attendance calculator**, and supports an **immutable, reason-required manual attendance correction & administrator dispute review workflow**.

---

## 1. Project Objectives

- Replace time-consuming manual roll calls with quick QR scanning on student mobile browsers.
- Protect against reused static QR screenshots using short-lived, server-validated rotating tokens.
- Enforce strict role-based access for **Students**, **Professors**, and **Administrators**.
- Prevent duplicate attendance through backend transactions and a database uniqueness constraint on `(session_id, student_id)`.
- Provide students with transparent subject-wise percentages and a **75% eligibility calculator**.
- Support genuine technical failures (Wi-Fi drop, camera freeze, token expiry) through a **professor-controlled manual correction workflow** backed by an immutable audit trail.

---

## 2. Key Features

### Student Portal
- **Dashboard**: Overall attendance percentage, conducted/attended counts, subject cards, and recent activity.
- **Mobile-First Bottom Navigation**: `Home | Attendance | SCAN | History | Profile`.
- **Dedicated QR Scanner**: Browser camera preview (`html5-qrcode`) with scan lock, explicit error handling (`INVALID_QR`, `TOKEN_EXPIRED`, `SESSION_CLOSED`, `NOT_ENROLLED`, `DUPLICATE_ATTENDANCE`, camera permission errors), plus a token fallback input.
- **75% Attendance Calculator**: Shows exact consecutive classes required to reach 75%, or how many classes can safely be missed when already above 75%, plus an interactive What-If simulator.
- **Subject Details & History**: Filterable session log displaying QR scans and `Present (Manual Correction)` entries.

### Professor Portal
- **Assigned Subjects**: Professors can only view and start sessions for subjects assigned to them.
- **Live Dynamic QR Session**: Displays a large high-contrast QR code that automatically refreshes every 20 seconds, shows a visual countdown, and updates the live attendee list every 5 seconds.
- **End Session Control**: Confirmation prompt, stops QR generation, invalidates outstanding tokens, and rejects subsequent submissions.
- **Session Roster & Manual Correction**: Searchable roster showing Present/Absent students; allows changing an `Absent` student to `Present` only after entering a mandatory reason.
- **Reports**: Session-wise attendance, student-wise effective summaries, and read-only manual correction history.

### Administrator Portal
- **Dashboard**: System-wide totals and recent activity/corrections.
- **Account & Academic Management**: Create/edit/activate/deactivate Student and Professor accounts, manage Subjects, Teaching Assignments, and Student Enrollments (with duplicate prevention).
- **Correction Audit Log**: Read-only inspection across all subjects with filters by subject, professor, review status, and search query.
- **Exceptional Dispute Reviews**: Log separate review decisions (`ACCEPTED`, `REJECTED`, `FURTHER_REVIEW_REQUIRED`) with mandatory review notes without overwriting the original correction record.

---

## 3. Technology Stack

- **Frontend**: HTML5, CSS3, Vanilla JavaScript, Fetch API, Lucide Icons, `html5-qrcode`
- **Backend**: Node.js, Express.js, `express-session`, `bcrypt`, `qrcode`, `dotenv`
- **Database**: SQLite (`better-sqlite3`) with `PRAGMA foreign_keys = ON`, unique constraints, transactions, and immutability triggers

---

## 4. Folder Structure

```text
attendx/
├── backend/
│   ├── config/env.js
│   ├── controllers/
│   │   ├── adminController.js
│   │   ├── authController.js
│   │   ├── professorController.js
│   │   └── studentController.js
│   ├── database/
│   │   ├── db.js
│   │   ├── schema.sql
│   │   └── seed.js
│   ├── middleware/
│   │   ├── auth.js
│   │   ├── errorHandler.js
│   │   └── sessionStore.js
│   ├── routes/
│   │   ├── adminRoutes.js
│   │   ├── authRoutes.js
│   │   ├── professorRoutes.js
│   │   └── studentRoutes.js
│   ├── utils/
│   │   ├── attendanceUtils.js
│   │   └── tokenUtils.js
│   └── server.js
├── frontend/
│   ├── index.html
│   ├── login.html
│   ├── assets/logo.svg
│   ├── css/ (style.css, auth.css, student.css, professor.css, admin.css, responsive.css)
│   ├── js/  (api.js, auth.js, utilities.js, student.js, qr-scanner.js, professor.js, qr-session.js, admin.js)
│   ├── student/   (dashboard, scan, attendance, subject-details, history, profile)
│   ├── professor/ (dashboard, subjects, sessions, live-session, roster, reports)
│   └── admin/     (dashboard, students, professors, subjects, assignments, enrollments, correction-audit, dispute-reviews)
├── tests/api.test.js
├── .env.example
├── package.json
├── README.md
└── CODE_EXPLANATION.md
```

---

## 5. Installation & Running Instructions

### Prerequisites
- **Node.js** v18+ (tested on Node v24.19.0) and **npm**

### Setup Steps
1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables (`.env` is included for local development; see `.env.example`):
   ```env
   PORT=3000
   SESSION_SECRET=attendx-dev-secret-change-in-production
   DB_PATH=./backend/database/attendx.db
   QR_REFRESH_SECONDS=20
   QR_EXPIRY_SECONDS=25
   ```
3. Initialize and seed the SQLite database (also runs automatically on first server start):
   ```bash
   npm run seed
   ```
   To wipe and re-seed fresh demo data:
   ```bash
   node backend/database/seed.js --reset
   ```
4. Start the server (serves both the REST API and the HTML/CSS/JS frontend):
   ```bash
   npm start
   ```
5. Open in your browser:
   ```text
   http://localhost:3000
   ```
6. Run the automated test suite:
   ```bash
   npm test
   ```

---

## 6. Demo Login Credentials

| Role | Name | Email | Password | Notes |
| --- | --- | --- | --- | --- |
| **Student** | Arpit Mani Tripathi (`2501660100038`) | `arpit.student@attendx.edu` | `Student@123` | Enrolled in CS401–CS404 |
| **Student** | Ansh Tiwari (`2501660100028`) | `ansh.student@attendx.edu` | `Student@123` | Enrolled in CS401–CS404 |
| **Student** | Anubhav Mishra (`2501660100031`) | `anubhav.student@attendx.edu` | `Student@123` | Enrolled in CS401–CS404 |
| **Student (Sec B)** | Rohan Yadav (`2501660100049`) | `rohan.student@attendx.edu` | `Student@123` | Enrolled in CS405 only (for testing `NOT_ENROLLED`) |
| **Professor** | Mr. Srinath Dwivedi | `srinath.prof@attendx.edu` | `Prof@123` | Assigned to CS401, CS402 |
| **Professor** | Dr. Meera Nair | `meera.prof@attendx.edu` | `Prof@123` | Assigned to CS403, CS404, CS405 |
| **Administrator** | Academic Administrator | `admin@attendx.edu` | `Admin@123` | Full setup, audit & dispute review |

---

## 7. Camera Access for Local Testing vs Deployment

Modern browsers restrict `navigator.mediaDevices.getUserMedia` (camera access) to **secure contexts**:
- **Local laptop testing**: `http://localhost:3000` and `http://127.0.0.1:3000` are treated as secure contexts by browsers, so the camera scanner works directly.
- **Testing on a smartphone over LAN (`http://192.168.x.x:3000`)**: Browsers block camera access over plain HTTP on LAN IPs. For live phone demonstrations:
  - Either use **USB port forwarding** on Android (`adb reverse tcp:3000 tcp:3000` and open `http://localhost:3000` on the phone),
  - Or tunnel/deploy behind **HTTPS** (e.g., Render, Railway, Nginx + Let's Encrypt, or a local HTTPS tunnel),
  - Or use the built-in **Paste Attendance Token** fallback field on `/student/scan.html` during non-HTTPS classroom testing.

---

## 8. REST API Overview

- **Auth**: `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- **Student**: `GET /api/student/dashboard`, `GET /api/student/subjects`, `GET /api/student/subjects/:subjectId`, `GET /api/student/history`, `POST /api/student/scan`
- **Professor**: `GET /api/professor/dashboard`, `GET /api/professor/subjects`, `GET /api/professor/subjects/:subjectId`, `GET /api/professor/sessions`, `POST /api/professor/sessions`, `GET /api/professor/sessions/:sessionId`, `POST /api/professor/sessions/:sessionId/refresh-qr`, `POST /api/professor/sessions/:sessionId/close`, `GET /api/professor/sessions/:sessionId/roster`, `POST /api/professor/sessions/:sessionId/manual-correction`, `GET /api/professor/reports`
- **Admin**: `GET /api/admin/dashboard`, `GET/POST /api/admin/students`, `PUT /api/admin/students/:studentId`, `GET/POST /api/admin/professors`, `PUT /api/admin/professors/:professorId`, `PATCH /api/admin/users/:userId/status`, `GET/POST /api/admin/subjects`, `PUT /api/admin/subjects/:subjectId`, `GET/POST /api/admin/assignments`, `DELETE /api/admin/assignments/:assignmentId`, `GET/POST /api/admin/enrollments`, `DELETE /api/admin/enrollments/:enrollmentId`, `GET /api/admin/correction-audit`, `GET /api/admin/disputes/:correctionId`, `POST /api/admin/disputes/:correctionId/review`

---

## 9. Important Scope & Limitations Note

As documented in the AttendX project report, dynamic rotating QR codes reduce the useful lifetime of old screenshots, **but do not completely eliminate proxy attendance** because a live screenshot could still be shared before the 20-second token expires. Future versions may evaluate face verification, institutional network verification, and proximity safeguards.
