const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'attendx-test-'));
const tempDbPath = path.join(tempDir, 'test.db');

const { createApp } = require('../backend/server');
const { getDb, closeDb } = require('../backend/database/db');
const { calculateAttendanceMetrics } = require('../backend/utils/attendanceUtils');

let server;
let baseUrl;

/**
 * Simple cookie-aware HTTP client for testing Express session endpoints.
 */
class TestClient {
  constructor() {
    this.cookie = '';
  }

  async request(method, urlPath, body) {
    const headers = {};
    if (this.cookie) headers.Cookie = this.cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      this.cookie = setCookie.split(';')[0];
    }

    const data = await res.json();
    return { status: res.status, data };
  }

  async login(email, password) {
    return this.request('POST', '/api/auth/login', { email, password });
  }
}

test.before(async () => {
  const app = createApp(tempDbPath);
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  closeDb();
  fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('1. Attendance percentage and 75% calculator formulas', () => {
  const zero = calculateAttendanceMetrics(0, 0);
  assert.equal(zero.percentage, null);
  assert.equal(zero.percentageText, 'N/A');

  const below = calculateAttendanceMetrics(3, 5);
  assert.equal(below.percentage, 60);
  assert.equal(below.requiredClasses, 3);
  assert.equal(below.canMissClasses, 0);

  const exact75 = calculateAttendanceMetrics(3, 4);
  assert.equal(exact75.percentage, 75);
  assert.equal(exact75.requiredClasses, 0);
  assert.equal(exact75.canMissClasses, 0);

  const high = calculateAttendanceMetrics(9, 10);
  assert.equal(high.percentage, 90);
  assert.equal(high.requiredClasses, 0);
  assert.equal(high.canMissClasses, 2);
});

test('2. Unauthenticated and cross-role requests are rejected', async () => {
  const anon = new TestClient();
  const res1 = await anon.request('GET', '/api/student/dashboard');
  assert.equal(res1.status, 401);

  const res2 = await anon.request('POST', '/api/student/scan', { token: 'abc' });
  assert.equal(res2.status, 401);

  const student = new TestClient();
  const loginRes = await student.login('arpit.student@attendx.edu', 'Student@123');
  assert.equal(loginRes.status, 200);
  assert.equal(loginRes.data.user.role, 'STUDENT');

  // Student must not access professor or admin endpoints
  const profAttempt = await student.request('GET', '/api/professor/dashboard');
  assert.equal(profAttempt.status, 403);

  const adminAttempt = await student.request('GET', '/api/admin/students');
  assert.equal(adminAttempt.status, 403);

  // Wrong password fails cleanly
  const bad = new TestClient();
  const badLogin = await bad.login('arpit.student@attendx.edu', 'WrongPass');
  assert.equal(badLogin.status, 401);
});

test('3. Dynamic QR lifecycle, validation, duplicate & concurrency protection, and session close', async () => {
  const prof1 = new TestClient();
  await prof1.login('srinath.prof@attendx.edu', 'Prof@123');

  const prof2 = new TestClient();
  await prof2.login('meera.prof@attendx.edu', 'Prof@123');

  // Professor 1 cannot start a session for CS403 (subjectId 3, assigned to Prof 2)
  const unauthStart = await prof1.request('POST', '/api/professor/sessions', { subjectId: 3 });
  assert.equal(unauthStart.status, 403);

  // Professor 1 starts a session for CS401 (subjectId 1)
  const startRes = await prof1.request('POST', '/api/professor/sessions', {
    subjectId: 1,
    notes: 'Test Live Lecture',
  });
  assert.equal(startRes.status, 201);
  const sessionId = startRes.data.session.session_id;
  const firstToken = startRes.data.qr.token;
  assert.ok(startRes.data.qr.qrDataUrl.startsWith('data:image/png;base64,'));

  // Refresh QR invalidates the first token
  const refreshRes = await prof1.request('POST', `/api/professor/sessions/${sessionId}/refresh-qr`, {});
  assert.equal(refreshRes.status, 200);
  const secondToken = refreshRes.data.qr.token;
  assert.notEqual(firstToken, secondToken);

  const studentArpit = new TestClient();
  await studentArpit.login('arpit.student@attendx.edu', 'Student@123');

  // Old replaced token must be rejected
  const oldTokenScan = await studentArpit.request('POST', '/api/student/scan', { token: firstToken });
  assert.equal(oldTokenScan.status, 410);
  assert.equal(oldTokenScan.data.code, 'TOKEN_EXPIRED');

  // Malformed/unknown token must be rejected
  const invalidScan = await studentArpit.request('POST', '/api/student/scan', { token: 'nonexistent-token' });
  assert.equal(invalidScan.status, 400);
  assert.equal(invalidScan.data.code, 'INVALID_QR');

  // Unenrolled student (Rohan in Sec B) cannot mark attendance for CS401
  const studentRohan = new TestClient();
  await studentRohan.login('rohan.student@attendx.edu', 'Student@123');
  const unenrolledScan = await studentRohan.request('POST', '/api/student/scan', { token: secondToken });
  assert.equal(unenrolledScan.status, 403);
  assert.equal(unenrolledScan.data.code, 'NOT_ENROLLED');

  // Concurrent duplicate scans by Arpit must create only ONE attendance record
  const [scanA, scanB] = await Promise.all([
    studentArpit.request('POST', '/api/student/scan', { token: secondToken }),
    studentArpit.request('POST', '/api/student/scan', { token: secondToken }),
  ]);
  const statuses = [scanA.status, scanB.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [201, 409]);

  // Repeated sequential scan must return duplicate
  const dupScan = await studentArpit.request('POST', '/api/student/scan', { token: secondToken });
  assert.equal(dupScan.status, 409);
  assert.equal(dupScan.data.code, 'DUPLICATE_ATTENDANCE');

  // Time-expired token must be rejected with 410 TOKEN_EXPIRED
  const db = getDb();
  const thirdRefresh = await prof1.request('POST', `/api/professor/sessions/${sessionId}/refresh-qr`, {});
  const thirdToken = thirdRefresh.data.qr.token;
  db.prepare(
    "UPDATE qr_tokens SET expires_at = ? WHERE session_id = ? AND status = 'ACTIVE'"
  ).run(new Date(Date.now() - 60000).toISOString(), sessionId);

  const studentPriya = new TestClient();
  await studentPriya.login('priya.student@attendx.edu', 'Student@123');
  const expiredScan = await studentPriya.request('POST', '/api/student/scan', { token: thirdToken });
  assert.equal(expiredScan.status, 410);
  assert.equal(expiredScan.data.code, 'TOKEN_EXPIRED');

  // Professor 2 cannot view or close Professor 1's session
  const unauthClose = await prof2.request('POST', `/api/professor/sessions/${sessionId}/close`, {});
  assert.equal(unauthClose.status, 403);

  // Close session
  const closeRes = await prof1.request('POST', `/api/professor/sessions/${sessionId}/close`, {});
  assert.equal(closeRes.status, 200);
  assert.equal(closeRes.data.session.status, 'CLOSED');

  // Scanning after session closes must return SESSION_CLOSED
  const studentAnsh = new TestClient();
  await studentAnsh.login('ansh.student@attendx.edu', 'Student@123');
  const closedScan = await studentAnsh.request('POST', '/api/student/scan', { token: secondToken });
  assert.equal(closedScan.status, 409);
  assert.equal(closedScan.data.code, 'SESSION_CLOSED');

  // Verify database uniqueness: exactly 1 row for Arpit in this session
  const countRow = db
    .prepare('SELECT COUNT(*) AS c FROM attendance WHERE session_id = ? AND student_id = 1')
    .get(sessionId);
  assert.equal(countRow.c, 1);
});

test('4. Manual attendance correction rules, atomicity, recalculation, and audit immutability', async () => {
  const prof1 = new TestClient();
  await prof1.login('srinath.prof@attendx.edu', 'Prof@123');

  const prof2 = new TestClient();
  await prof2.login('meera.prof@attendx.edu', 'Prof@123');

  // Get latest CS401 session (session 14 or the one created in Test 3 where Ansh is Absent and Arpit is Present)
  const sessList = await prof1.request('GET', '/api/professor/sessions?subjectId=1');
  const latestSessionId = sessList.data.sessions[0].session_id;

  // Empty reason must be rejected
  const emptyReason = await prof1.request(
    'POST',
    `/api/professor/sessions/${latestSessionId}/manual-correction`,
    { studentId: 2, reason: '   ' }
  );
  assert.equal(emptyReason.status, 400);
  assert.equal(emptyReason.data.code, 'REASON_REQUIRED');

  // Unassigned professor (Prof 2) must be rejected even if forging professorId in body
  const unauthCorr = await prof2.request(
    'POST',
    `/api/professor/sessions/${latestSessionId}/manual-correction`,
    { studentId: 2, professorId: 1, reason: 'Trying unauthorized override' }
  );
  assert.equal(unauthCorr.status, 403);
  assert.equal(unauthCorr.data.code, 'SUBJECT_NOT_ASSIGNED');

  // Unenrolled student (studentId 6 = Rohan) must be rejected
  const unenrolledCorr = await prof1.request(
    'POST',
    `/api/professor/sessions/${latestSessionId}/manual-correction`,
    { studentId: 6, reason: 'Student not in roster' }
  );
  assert.equal(unenrolledCorr.status, 403);

  // Student already marked Present by QR (studentId 1 = Arpit) must be rejected
  const alreadyPresent = await prof1.request(
    'POST',
    `/api/professor/sessions/${latestSessionId}/manual-correction`,
    { studentId: 1, reason: 'Duplicate check' }
  );
  assert.equal(alreadyPresent.status, 409);
  assert.equal(alreadyPresent.data.code, 'ALREADY_PRESENT');

  // Valid manual correction for Ansh (studentId 2, currently Absent)
  const validCorr = await prof1.request(
    'POST',
    `/api/professor/sessions/${latestSessionId}/manual-correction`,
    {
      studentId: 2,
      professorId: 999, // Forged ID must be ignored
      reason: 'Mobile camera froze during active QR window; student present in class.',
    }
  );
  assert.equal(validCorr.status, 201);
  const correctionId = validCorr.data.correction.correction_id;

  // Verify server recorded professor_id = 1, not forged 999
  const db = getDb();
  const auditRow = db
    .prepare('SELECT * FROM attendance_correction_log WHERE correction_id = ?')
    .get(correctionId);
  assert.equal(auditRow.professor_id, 1);
  assert.equal(auditRow.previous_status, 'ABSENT');
  assert.equal(auditRow.updated_status, 'PRESENT');

  // Verify DB triggers enforce immutability of correction log
  assert.throws(() => {
    db.prepare("UPDATE attendance_correction_log SET reason = 'Tampered' WHERE correction_id = ?").run(correctionId);
  });
  assert.throws(() => {
    db.prepare('DELETE FROM attendance_correction_log WHERE correction_id = ?').run(correctionId);
  });

  // Verify Ansh's student dashboard reflects 6/6 (100%) for CS401 after correction
  const studentAnsh = new TestClient();
  await studentAnsh.login('ansh.student@attendx.edu', 'Student@123');
  const anshDash = await studentAnsh.request('GET', '/api/student/dashboard');
  const cs401 = anshDash.data.subjects.find((s) => s.subject_code === 'CS401');
  assert.equal(cs401.attended, 6);
  assert.equal(cs401.conducted, 6);
  assert.equal(cs401.percentage, 100);
});

test('5. Administrator CRUD, duplicate prevention, audit filters, and dispute reviews', async () => {
  const admin = new TestClient();
  await admin.login('admin@attendx.edu', 'Admin@123');

  // Create new student
  const newStudent = await admin.request('POST', '/api/admin/students', {
    name: 'Test Student',
    email: 'test.student@attendx.edu',
    password: 'Password@123',
    rollNumber: '2501660100099',
    department: 'CSE',
    semester: 4,
    section: 'A',
  });
  assert.equal(newStudent.status, 201);

  // Duplicate student rejected
  const dupStudent = await admin.request('POST', '/api/admin/students', {
    name: 'Test Student 2',
    email: 'test.student@attendx.edu',
    password: 'Password@123',
    rollNumber: '2501660100100',
    department: 'CSE',
    semester: 4,
    section: 'A',
  });
  assert.equal(dupStudent.status, 409);

  // Deactivate new student and confirm login is rejected
  const deactivateRes = await admin.request(
    'PATCH',
    `/api/admin/users/${newStudent.data.userId}/status`,
    { accountStatus: 'INACTIVE' }
  );
  assert.equal(deactivateRes.status, 200);

  const deactivatedClient = new TestClient();
  const deactivatedLogin = await deactivatedClient.login('test.student@attendx.edu', 'Password@123');
  assert.equal(deactivatedLogin.status, 403);

  // Duplicate teaching assignment rejected
  const dupAssign = await admin.request('POST', '/api/admin/assignments', {
    professorId: 1,
    subjectId: 1,
    section: 'A',
  });
  assert.equal(dupAssign.status, 409);

  // Duplicate enrollment rejected
  const dupEnroll = await admin.request('POST', '/api/admin/enrollments', {
    studentId: 1,
    subjectId: 1,
  });
  assert.equal(dupEnroll.status, 409);

  // Audit filter & dispute review
  const auditRes = await admin.request('GET', '/api/admin/correction-audit?subjectId=1');
  assert.equal(auditRes.status, 200);
  assert.ok(auditRes.data.corrections.length >= 1);
  const targetCorrId = auditRes.data.corrections[0].correction_id;

  const emptyNoteReview = await admin.request(
    'POST',
    `/api/admin/disputes/${targetCorrId}/review`,
    { decision: 'ACCEPTED', reviewNote: '' }
  );
  assert.equal(emptyNoteReview.status, 400);

  const validReview = await admin.request(
    'POST',
    `/api/admin/disputes/${targetCorrId}/review`,
    { decision: 'FURTHER_REVIEW_REQUIRED', reviewNote: 'Requesting verification of lab entry.' }
  );
  assert.equal(validReview.status, 201);

  const disputeDetail = await admin.request('GET', `/api/admin/disputes/${targetCorrId}`);
  assert.equal(disputeDetail.status, 200);
  assert.equal(disputeDetail.data.reviews[0].decision, 'FURTHER_REVIEW_REQUIRED');
  // Original correction log remains intact
  assert.equal(disputeDetail.data.correction.updated_status, 'PRESENT');
});
