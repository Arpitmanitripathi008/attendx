PRAGMA foreign_keys = ON;

-- 1. USERS: Core authentication and role table
CREATE TABLE IF NOT EXISTS users (
  user_id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('STUDENT', 'PROFESSOR', 'ADMIN')),
  account_status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (account_status IN ('ACTIVE', 'INACTIVE')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- 2. STUDENTS: Academic profile extending USERS
CREATE TABLE IF NOT EXISTS students (
  student_id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(user_id) ON DELETE CASCADE,
  roll_number TEXT NOT NULL UNIQUE COLLATE NOCASE,
  department TEXT NOT NULL DEFAULT 'CSE',
  semester INTEGER NOT NULL CHECK (semester BETWEEN 1 AND 8),
  section TEXT NOT NULL
);

-- 3. PROFESSORS: Faculty profile extending USERS
CREATE TABLE IF NOT EXISTS professors (
  professor_id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(user_id) ON DELETE CASCADE,
  employee_code TEXT UNIQUE COLLATE NOCASE,
  department TEXT NOT NULL DEFAULT 'CSE'
);

-- 4. SUBJECTS: Academic subjects
CREATE TABLE IF NOT EXISTS subjects (
  subject_id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject_code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  subject_name TEXT NOT NULL,
  department TEXT NOT NULL DEFAULT 'CSE',
  semester INTEGER NOT NULL CHECK (semester BETWEEN 1 AND 8),
  section TEXT NOT NULL DEFAULT 'A'
);

-- 5. ENROLLMENTS: Many-to-many link between STUDENTS and SUBJECTS
CREATE TABLE IF NOT EXISTS enrollments (
  enrollment_id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
  subject_id INTEGER NOT NULL REFERENCES subjects(subject_id) ON DELETE CASCADE,
  academic_year TEXT NOT NULL DEFAULT '2026-27',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (student_id, subject_id)
);

-- 6. TEACHING_ASSIGNMENTS: Links PROFESSORS to SUBJECTS
CREATE TABLE IF NOT EXISTS teaching_assignments (
  assignment_id INTEGER PRIMARY KEY AUTOINCREMENT,
  professor_id INTEGER NOT NULL REFERENCES professors(professor_id) ON DELETE CASCADE,
  subject_id INTEGER NOT NULL REFERENCES subjects(subject_id) ON DELETE CASCADE,
  section TEXT NOT NULL DEFAULT 'A',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (professor_id, subject_id)
);

-- 7. ATTENDANCE_SESSIONS: Professor-controlled attendance sessions
CREATE TABLE IF NOT EXISTS attendance_sessions (
  session_id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject_id INTEGER NOT NULL REFERENCES subjects(subject_id) ON DELETE CASCADE,
  professor_id INTEGER NOT NULL REFERENCES professors(professor_id) ON DELETE CASCADE,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'CLOSED')),
  notes TEXT
);

-- 8. QR_TOKENS: Short-lived token hashes for active sessions
CREATE TABLE IF NOT EXISTS qr_tokens (
  token_id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES attendance_sessions(session_id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE', 'EXPIRED'))
);

-- 9. ATTENDANCE: Accepted attendance records (unique per session and student)
CREATE TABLE IF NOT EXISTS attendance (
  attendance_id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES attendance_sessions(session_id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
  marked_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PRESENT', 'ABSENT')),
  method TEXT NOT NULL DEFAULT 'QR' CHECK (method IN ('QR', 'MANUAL_CORRECTION')),
  UNIQUE (session_id, student_id)
);

-- 10. ATTENDANCE_CORRECTION_LOG: Immutable append-only audit log for manual overrides
CREATE TABLE IF NOT EXISTS attendance_correction_log (
  correction_id INTEGER PRIMARY KEY AUTOINCREMENT,
  attendance_id INTEGER NOT NULL REFERENCES attendance(attendance_id) ON DELETE RESTRICT,
  professor_id INTEGER NOT NULL REFERENCES professors(professor_id) ON DELETE RESTRICT,
  student_id INTEGER NOT NULL REFERENCES students(student_id) ON DELETE RESTRICT,
  subject_id INTEGER NOT NULL REFERENCES subjects(subject_id) ON DELETE RESTRICT,
  session_id INTEGER NOT NULL REFERENCES attendance_sessions(session_id) ON DELETE RESTRICT,
  previous_status TEXT NOT NULL CHECK (previous_status IN ('ABSENT')),
  updated_status TEXT NOT NULL CHECK (updated_status IN ('PRESENT')),
  reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
  corrected_at TEXT NOT NULL
);

-- 11. CORRECTION_REVIEW_LOG: Immutable append-only administrator dispute reviews
CREATE TABLE IF NOT EXISTS correction_review_log (
  review_id INTEGER PRIMARY KEY AUTOINCREMENT,
  correction_id INTEGER NOT NULL REFERENCES attendance_correction_log(correction_id) ON DELETE RESTRICT,
  admin_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
  decision TEXT NOT NULL CHECK (decision IN ('ACCEPTED', 'REJECTED', 'FURTHER_REVIEW_REQUIRED')),
  review_note TEXT NOT NULL CHECK (length(trim(review_note)) > 0),
  reviewed_at TEXT NOT NULL
);

-- 12. HTTP_SESSIONS: Persistent server-side Express sessions
CREATE TABLE IF NOT EXISTS http_sessions (
  sid TEXT PRIMARY KEY,
  sess TEXT NOT NULL,
  expired INTEGER NOT NULL
);

-- Indexes for common query paths
CREATE INDEX IF NOT EXISTS idx_students_user_id ON students(user_id);
CREATE INDEX IF NOT EXISTS idx_professors_user_id ON professors(user_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_student ON enrollments(student_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_subject ON enrollments(subject_id);
CREATE INDEX IF NOT EXISTS idx_assignments_prof ON teaching_assignments(professor_id);
CREATE INDEX IF NOT EXISTS idx_assignments_subject ON teaching_assignments(subject_id);
CREATE INDEX IF NOT EXISTS idx_sessions_subject ON attendance_sessions(subject_id);
CREATE INDEX IF NOT EXISTS idx_sessions_prof ON attendance_sessions(professor_id);
CREATE INDEX IF NOT EXISTS idx_sessions_status ON attendance_sessions(status);
CREATE INDEX IF NOT EXISTS idx_qr_tokens_session ON qr_tokens(session_id);
CREATE INDEX IF NOT EXISTS idx_qr_tokens_hash ON qr_tokens(token_hash);
CREATE INDEX IF NOT EXISTS idx_attendance_session ON attendance(session_id);
CREATE INDEX IF NOT EXISTS idx_attendance_student ON attendance(student_id);
CREATE INDEX IF NOT EXISTS idx_correction_log_session ON attendance_correction_log(session_id);
CREATE INDEX IF NOT EXISTS idx_correction_log_student ON attendance_correction_log(student_id);
CREATE INDEX IF NOT EXISTS idx_correction_log_subject ON attendance_correction_log(subject_id);
CREATE INDEX IF NOT EXISTS idx_review_log_correction ON correction_review_log(correction_id);
CREATE INDEX IF NOT EXISTS idx_http_sessions_expired ON http_sessions(expired);

-- Immutability triggers: Prevent updating or deleting correction audit records
CREATE TRIGGER IF NOT EXISTS prevent_correction_log_update
BEFORE UPDATE ON attendance_correction_log
BEGIN
  SELECT RAISE(ABORT, 'Correction audit log records are immutable and cannot be updated.');
END;

CREATE TRIGGER IF NOT EXISTS prevent_correction_log_delete
BEFORE DELETE ON attendance_correction_log
BEGIN
  SELECT RAISE(ABORT, 'Correction audit log records are immutable and cannot be deleted.');
END;

-- Immutability triggers: Prevent updating or deleting dispute review records
CREATE TRIGGER IF NOT EXISTS prevent_review_log_update
BEFORE UPDATE ON correction_review_log
BEGIN
  SELECT RAISE(ABORT, 'Correction review log records are immutable and cannot be updated.');
END;

CREATE TRIGGER IF NOT EXISTS prevent_review_log_delete
BEFORE DELETE ON correction_review_log
BEGIN
  SELECT RAISE(ABORT, 'Correction review log records are immutable and cannot be deleted.');
END;
