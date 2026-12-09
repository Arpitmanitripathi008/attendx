const config = require('../config/env');
const { getDb } = require('../database/db');
const {
  generateRawToken,
  hashToken,
  generateQrDataUrl,
} = require('../utils/tokenUtils');
const { calculateAttendanceMetrics } = require('../utils/attendanceUtils');

/**
 * Checks whether the authenticated professor is assigned to the given subject.
 */
function verifyProfessorAssignment(db, professorId, subjectId) {
  return db
    .prepare(
      `SELECT ta.assignment_id, sub.subject_id, sub.subject_code, sub.subject_name, sub.department, sub.semester, sub.section
       FROM teaching_assignments ta
       JOIN subjects sub ON sub.subject_id = ta.subject_id
       WHERE ta.professor_id = ? AND ta.subject_id = ?`
    )
    .get(professorId, subjectId);
}

/**
 * Helper to create a new active QR token for a session and return QR image data.
 */
async function issueSessionQrToken(db, sessionId, req) {
  const rawToken = generateRawToken();
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + config.qrExpirySeconds * 1000).toISOString();

  const tx = db.transaction(() => {
    db.prepare(
      "UPDATE qr_tokens SET status = 'INACTIVE' WHERE session_id = ? AND status = 'ACTIVE'"
    ).run(sessionId);

    db.prepare(
      `INSERT INTO qr_tokens (session_id, token_hash, created_at, expires_at, status)
       VALUES (?, ?, ?, ?, 'ACTIVE')`
    ).run(sessionId, tokenHash, createdAt, expiresAt);
  });
  tx();

  // Build QR payload (full scan URL when host header is present so phone cameras can open it directly)
  const host = req.get('host');
  const payload = host
    ? `${req.protocol}://${host}/student/scan.html?token=${encodeURIComponent(rawToken)}`
    : rawToken;

  const qrDataUrl = await generateQrDataUrl(payload);

  return {
    qrDataUrl,
    token: rawToken,
    createdAt,
    expiresAt,
    serverTime: createdAt,
    refreshSeconds: config.qrRefreshSeconds,
    expirySeconds: config.qrExpirySeconds,
  };
}

/**
 * GET /api/professor/dashboard
 */
function getDashboard(req, res, next) {
  try {
    const db = getDb();
    const professorId = req.user.professor.professor_id;

    const subjects = db
      .prepare(
        `SELECT
           sub.subject_id,
           sub.subject_code,
           sub.subject_name,
           sub.department,
           sub.semester,
           sub.section,
           (SELECT COUNT(*) FROM enrollments e WHERE e.subject_id = sub.subject_id) AS enrolled_count,
           (SELECT COUNT(*) FROM attendance_sessions s WHERE s.subject_id = sub.subject_id) AS total_sessions,
           (SELECT s2.session_id FROM attendance_sessions s2 WHERE s2.subject_id = sub.subject_id AND s2.status = 'ACTIVE' LIMIT 1) AS active_session_id
         FROM teaching_assignments ta
         JOIN subjects sub ON sub.subject_id = ta.subject_id
         WHERE ta.professor_id = ?
         ORDER BY sub.subject_code ASC`
      )
      .all(professorId);

    const recentSessions = db
      .prepare(
        `SELECT
           s.session_id,
           s.subject_id,
           sub.subject_code,
           sub.subject_name,
           sub.section,
           s.started_at,
           s.ended_at,
           s.status,
           s.notes,
           (SELECT COUNT(*) FROM attendance a WHERE a.session_id = s.session_id AND a.status = 'PRESENT') AS present_count,
           (SELECT COUNT(*) FROM enrollments e WHERE e.subject_id = s.subject_id) AS enrolled_count
         FROM attendance_sessions s
         JOIN subjects sub ON sub.subject_id = s.subject_id
         JOIN teaching_assignments ta ON ta.subject_id = s.subject_id AND ta.professor_id = ?
         ORDER BY s.started_at DESC
         LIMIT 8`
      )
      .all(professorId);

    const totalSessions = subjects.reduce((sum, s) => sum + s.total_sessions, 0);
    const activeSession = recentSessions.find((s) => s.status === 'ACTIVE') || null;

    return res.json({
      success: true,
      profile: {
        user_id: req.user.user_id,
        name: req.user.name,
        email: req.user.email,
        professor_id: professorId,
        employee_code: req.user.professor.employee_code,
        department: req.user.professor.department,
      },
      stats: {
        assignedSubjects: subjects.length,
        totalSessions,
      },
      activeSession,
      subjects,
      recentSessions,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/professor/subjects
 */
function getSubjects(req, res, next) {
  try {
    const db = getDb();
    const professorId = req.user.professor.professor_id;

    const subjects = db
      .prepare(
        `SELECT
           sub.subject_id,
           sub.subject_code,
           sub.subject_name,
           sub.department,
           sub.semester,
           sub.section,
           (SELECT COUNT(*) FROM enrollments e WHERE e.subject_id = sub.subject_id) AS enrolled_count,
           (SELECT COUNT(*) FROM attendance_sessions s WHERE s.subject_id = sub.subject_id AND s.status = 'CLOSED') AS conducted_sessions,
           (SELECT s2.session_id FROM attendance_sessions s2 WHERE s2.subject_id = sub.subject_id AND s2.status = 'ACTIVE' LIMIT 1) AS active_session_id
         FROM teaching_assignments ta
         JOIN subjects sub ON sub.subject_id = ta.subject_id
         WHERE ta.professor_id = ?
         ORDER BY sub.subject_code ASC`
      )
      .all(professorId);

    return res.json({
      success: true,
      subjects,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/professor/subjects/:subjectId
 */
function getSubjectDetails(req, res, next) {
  try {
    const db = getDb();
    const professorId = req.user.professor.professor_id;
    const subjectId = parseInt(req.params.subjectId, 10);

    if (Number.isNaN(subjectId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_SUBJECT_ID',
        message: 'Invalid subject ID.',
      });
    }

    const assigned = verifyProfessorAssignment(db, professorId, subjectId);
    if (!assigned) {
      return res.status(403).json({
        success: false,
        code: 'SUBJECT_NOT_ASSIGNED',
        message: 'Access denied. This subject is not assigned to you.',
      });
    }

    const sessions = db
      .prepare(
        `SELECT
           s.session_id,
           s.started_at,
           s.ended_at,
           s.status,
           s.notes,
           (SELECT COUNT(*) FROM attendance a WHERE a.session_id = s.session_id AND a.status = 'PRESENT') AS present_count,
           (SELECT COUNT(*) FROM enrollments e WHERE e.subject_id = s.subject_id) AS enrolled_count
         FROM attendance_sessions s
         WHERE s.subject_id = ?
         ORDER BY s.started_at DESC`
      )
      .all(subjectId);

    const conductedCount = sessions.filter((s) => s.status === 'CLOSED').length;

    const enrolledStudents = db
      .prepare(
        `SELECT
           st.student_id,
           st.roll_number,
           u.name,
           u.email,
           st.semester,
           st.section,
           COUNT(DISTINCT CASE WHEN s.status = 'CLOSED' AND a.status = 'PRESENT' THEN s.session_id END) AS attended_count
         FROM enrollments e
         JOIN students st ON st.student_id = e.student_id
         JOIN users u ON u.user_id = st.user_id
         LEFT JOIN attendance_sessions s ON s.subject_id = e.subject_id AND s.status = 'CLOSED'
         LEFT JOIN attendance a ON a.session_id = s.session_id AND a.student_id = st.student_id
         WHERE e.subject_id = ?
         GROUP BY st.student_id
         ORDER BY st.roll_number ASC`
      )
      .all(subjectId)
      .map((st) => ({
        ...st,
        ...calculateAttendanceMetrics(st.attended_count, conductedCount),
      }));

    return res.json({
      success: true,
      subject: {
        ...assigned,
        enrolled_count: enrolledStudents.length,
        conducted_sessions: conductedCount,
      },
      sessions,
      enrolledStudents,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/professor/sessions
 */
function getSessions(req, res, next) {
  try {
    const db = getDb();
    const professorId = req.user.professor.professor_id;
    const subjectIdFilter = req.query.subjectId ? parseInt(req.query.subjectId, 10) : null;

    if (subjectIdFilter && !Number.isNaN(subjectIdFilter)) {
      const assigned = verifyProfessorAssignment(db, professorId, subjectIdFilter);
      if (!assigned) {
        return res.status(403).json({
          success: false,
          code: 'SUBJECT_NOT_ASSIGNED',
          message: 'Access denied. This subject is not assigned to you.',
        });
      }
    }

    let query = `
      SELECT
        s.session_id,
        s.subject_id,
        sub.subject_code,
        sub.subject_name,
        sub.section,
        s.started_at,
        s.ended_at,
        s.status,
        s.notes,
        (SELECT COUNT(*) FROM attendance a WHERE a.session_id = s.session_id AND a.status = 'PRESENT') AS present_count,
        (SELECT COUNT(*) FROM enrollments e WHERE e.subject_id = s.subject_id) AS enrolled_count
      FROM attendance_sessions s
      JOIN subjects sub ON sub.subject_id = s.subject_id
      JOIN teaching_assignments ta ON ta.subject_id = s.subject_id AND ta.professor_id = ?
    `;
    const params = [professorId];

    if (subjectIdFilter && !Number.isNaN(subjectIdFilter)) {
      query += ' WHERE s.subject_id = ?';
      params.push(subjectIdFilter);
    }

    query += ' ORDER BY s.started_at DESC';

    const sessions = db.prepare(query).all(...params);
    return res.json({
      success: true,
      sessions,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/professor/sessions
 * Starts a new active attendance session for an assigned subject and generates the first QR token.
 */
async function startSession(req, res, next) {
  try {
    const db = getDb();
    const professorId = req.user.professor.professor_id;
    const subjectId = parseInt(req.body && req.body.subjectId, 10);
    const notes = req.body && typeof req.body.notes === 'string' ? req.body.notes.trim() : null;

    if (Number.isNaN(subjectId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_SUBJECT_ID',
        message: 'Please select a valid subject.',
      });
    }

    const assigned = verifyProfessorAssignment(db, professorId, subjectId);
    if (!assigned) {
      return res.status(403).json({
        success: false,
        code: 'SUBJECT_NOT_ASSIGNED',
        message: 'You are not assigned to this subject and cannot start attendance for it.',
      });
    }

    // Prevent opening multiple simultaneous active sessions for the same subject
    const existingActive = db
      .prepare(
        "SELECT session_id FROM attendance_sessions WHERE subject_id = ? AND status = 'ACTIVE'"
      )
      .get(subjectId);

    if (existingActive) {
      return res.status(409).json({
        success: false,
        code: 'ACTIVE_SESSION_EXISTS',
        message: 'An active attendance session already exists for this subject.',
        session_id: existingActive.session_id,
      });
    }

    const startedAt = new Date().toISOString();
    const insertResult = db
      .prepare(
        `INSERT INTO attendance_sessions (subject_id, professor_id, started_at, status, notes)
         VALUES (?, ?, ?, 'ACTIVE', ?)`
      )
      .run(subjectId, professorId, startedAt, notes || null);

    const sessionId = insertResult.lastInsertRowid;
    const qr = await issueSessionQrToken(db, sessionId, req);

    const session = db
      .prepare(
        `SELECT s.*, sub.subject_code, sub.subject_name, sub.section, sub.semester
         FROM attendance_sessions s
         JOIN subjects sub ON sub.subject_id = s.subject_id
         WHERE s.session_id = ?`
      )
      .get(sessionId);

    return res.status(201).json({
      success: true,
      message: 'Attendance session started.',
      session,
      qr,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Helper to fetch a session and ensure the current professor is assigned to its subject.
 */
function getAuthorizedSession(db, professorId, sessionId) {
  const session = db
    .prepare(
      `SELECT
         s.*,
         sub.subject_code,
         sub.subject_name,
         sub.department,
         sub.semester,
         sub.section,
         (SELECT COUNT(*) FROM enrollments e WHERE e.subject_id = s.subject_id) AS enrolled_count,
         (SELECT COUNT(*) FROM attendance a WHERE a.session_id = s.session_id AND a.status = 'PRESENT') AS present_count
       FROM attendance_sessions s
       JOIN subjects sub ON sub.subject_id = s.subject_id
       WHERE s.session_id = ?`
    )
    .get(sessionId);

  if (!session) {
    return { errorStatus: 404, errorCode: 'SESSION_NOT_FOUND', errorMessage: 'Attendance session not found.' };
  }

  const assigned = verifyProfessorAssignment(db, professorId, session.subject_id);
  if (!assigned) {
    return {
      errorStatus: 403,
      errorCode: 'SUBJECT_NOT_ASSIGNED',
      errorMessage: 'Access denied. You are not assigned to this session\'s subject.',
    };
  }

  return { session };
}

/**
 * GET /api/professor/sessions/:sessionId
 */
function getSessionDetails(req, res, next) {
  try {
    const db = getDb();
    const professorId = req.user.professor.professor_id;
    const sessionId = parseInt(req.params.sessionId, 10);

    if (Number.isNaN(sessionId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_SESSION_ID',
        message: 'Invalid session ID.',
      });
    }

    const { session, errorStatus, errorCode, errorMessage } = getAuthorizedSession(
      db,
      professorId,
      sessionId
    );
    if (errorStatus) {
      return res.status(errorStatus).json({ success: false, code: errorCode, message: errorMessage });
    }

    return res.json({
      success: true,
      session,
      config: {
        refreshSeconds: config.qrRefreshSeconds,
        expirySeconds: config.qrExpirySeconds,
      },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/professor/sessions/:sessionId/refresh-qr
 * Invalidates prior active tokens for the session and generates a fresh dynamic QR token.
 */
async function refreshSessionQr(req, res, next) {
  try {
    const db = getDb();
    const professorId = req.user.professor.professor_id;
    const sessionId = parseInt(req.params.sessionId, 10);

    if (Number.isNaN(sessionId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_SESSION_ID',
        message: 'Invalid session ID.',
      });
    }

    const { session, errorStatus, errorCode, errorMessage } = getAuthorizedSession(
      db,
      professorId,
      sessionId
    );
    if (errorStatus) {
      return res.status(errorStatus).json({ success: false, code: errorCode, message: errorMessage });
    }

    if (session.status !== 'ACTIVE') {
      return res.status(409).json({
        success: false,
        code: 'SESSION_CLOSED',
        message: 'Cannot refresh QR code because this session has already ended.',
      });
    }

    const qr = await issueSessionQrToken(db, sessionId, req);

    return res.json({
      success: true,
      session,
      qr,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/professor/sessions/:sessionId/close
 * Finalizes the session, records ended_at, and invalidates outstanding tokens.
 */
function closeSession(req, res, next) {
  try {
    const db = getDb();
    const professorId = req.user.professor.professor_id;
    const sessionId = parseInt(req.params.sessionId, 10);

    if (Number.isNaN(sessionId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_SESSION_ID',
        message: 'Invalid session ID.',
      });
    }

    const { session, errorStatus, errorCode, errorMessage } = getAuthorizedSession(
      db,
      professorId,
      sessionId
    );
    if (errorStatus) {
      return res.status(errorStatus).json({ success: false, code: errorCode, message: errorMessage });
    }

    if (session.status === 'CLOSED') {
      return res.status(409).json({
        success: false,
        code: 'SESSION_ALREADY_CLOSED',
        message: 'This session is already closed.',
      });
    }

    const endedAt = new Date().toISOString();
    const tx = db.transaction(() => {
      db.prepare(
        "UPDATE attendance_sessions SET status = 'CLOSED', ended_at = ? WHERE session_id = ?"
      ).run(endedAt, sessionId);

      db.prepare(
        "UPDATE qr_tokens SET status = 'INACTIVE' WHERE session_id = ? AND status = 'ACTIVE'"
      ).run(sessionId);
    });
    tx();

    const updated = getAuthorizedSession(db, professorId, sessionId).session;

    return res.json({
      success: true,
      message: 'Attendance session closed. Further QR submissions are now rejected.',
      session: updated,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/professor/sessions/:sessionId/roster
 * Returns all enrolled students with effective attendance status for this session.
 */
function getSessionRoster(req, res, next) {
  try {
    const db = getDb();
    const professorId = req.user.professor.professor_id;
    const sessionId = parseInt(req.params.sessionId, 10);
    const search = req.query.search ? String(req.query.search).trim().toLowerCase() : '';

    if (Number.isNaN(sessionId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_SESSION_ID',
        message: 'Invalid session ID.',
      });
    }

    const { session, errorStatus, errorCode, errorMessage } = getAuthorizedSession(
      db,
      professorId,
      sessionId
    );
    if (errorStatus) {
      return res.status(errorStatus).json({ success: false, code: errorCode, message: errorMessage });
    }

    let roster = db
      .prepare(
        `SELECT
           st.student_id,
           st.roll_number,
           u.name,
           u.email,
           st.semester,
           st.section,
           a.attendance_id,
           COALESCE(a.status, 'ABSENT') AS effective_status,
           a.marked_at,
           a.method,
           acl.correction_id,
           acl.reason AS correction_reason,
           acl.corrected_at
         FROM enrollments e
         JOIN students st ON st.student_id = e.student_id
         JOIN users u ON u.user_id = st.user_id
         LEFT JOIN attendance a ON a.session_id = ? AND a.student_id = st.student_id
         LEFT JOIN attendance_correction_log acl ON acl.attendance_id = a.attendance_id
         WHERE e.subject_id = ?
         ORDER BY st.roll_number ASC`
      )
      .all(sessionId, session.subject_id);

    if (search) {
      roster = roster.filter(
        (r) =>
          r.name.toLowerCase().includes(search) ||
          r.roll_number.toLowerCase().includes(search)
      );
    }

    return res.json({
      success: true,
      session,
      roster,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/professor/sessions/:sessionId/manual-correction
 * Atomically converts an eligible Absent student record to Present and logs an immutable audit entry.
 */
function submitManualCorrection(req, res, next) {
  try {
    const db = getDb();
    // Always derive professor ID from authenticated server-side session
    const professorId = req.user.professor.professor_id;
    const sessionId = parseInt(req.params.sessionId, 10);
    const studentId = parseInt(req.body && req.body.studentId, 10);
    const reason = req.body && typeof req.body.reason === 'string' ? req.body.reason.trim() : '';

    if (Number.isNaN(sessionId) || Number.isNaN(studentId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_INPUT',
        message: 'Valid session ID and student ID are required.',
      });
    }

    if (!reason) {
      return res.status(400).json({
        success: false,
        code: 'REASON_REQUIRED',
        message: 'A mandatory reason is required for manual attendance correction.',
      });
    }

    const { session, errorStatus, errorCode, errorMessage } = getAuthorizedSession(
      db,
      professorId,
      sessionId
    );
    if (errorStatus) {
      return res.status(errorStatus).json({ success: false, code: errorCode, message: errorMessage });
    }

    // Verify student is enrolled in the session's subject
    const enrolled = db
      .prepare(
        `SELECT e.enrollment_id, u.name AS student_name, st.roll_number
         FROM enrollments e
         JOIN students st ON st.student_id = e.student_id
         JOIN users u ON u.user_id = st.user_id
         WHERE e.subject_id = ? AND e.student_id = ?`
      )
      .get(session.subject_id, studentId);

    if (!enrolled) {
      return res.status(403).json({
        success: false,
        code: 'STUDENT_NOT_ENROLLED',
        message: 'Selected student is not enrolled in this subject.',
      });
    }

    const now = new Date().toISOString();

    const correctionTx = db.transaction(() => {
      const existing = db
        .prepare('SELECT attendance_id, status FROM attendance WHERE session_id = ? AND student_id = ?')
        .get(sessionId, studentId);

      if (existing && existing.status === 'PRESENT') {
        return { outcome: 'ALREADY_PRESENT' };
      }

      let attendanceId;
      if (existing && existing.status === 'ABSENT') {
        db.prepare(
          "UPDATE attendance SET status = 'PRESENT', method = 'MANUAL_CORRECTION', marked_at = ? WHERE attendance_id = ?"
        ).run(now, existing.attendance_id);
        attendanceId = existing.attendance_id;
      } else {
        const insertAtt = db
          .prepare(
            `INSERT INTO attendance (session_id, student_id, marked_at, status, method)
             VALUES (?, ?, ?, 'PRESENT', 'MANUAL_CORRECTION')`
          )
          .run(sessionId, studentId, now);
        attendanceId = insertAtt.lastInsertRowid;
      }

      const insertAudit = db
        .prepare(
          `INSERT INTO attendance_correction_log
           (attendance_id, professor_id, student_id, subject_id, session_id, previous_status, updated_status, reason, corrected_at)
           VALUES (?, ?, ?, ?, ?, 'ABSENT', 'PRESENT', ?, ?)`
        )
        .run(
          attendanceId,
          professorId,
          studentId,
          session.subject_id,
          sessionId,
          reason,
          now
        );

      return {
        outcome: 'SUCCESS',
        attendanceId,
        correctionId: insertAudit.lastInsertRowid,
      };
    });

    const result = correctionTx();

    if (result.outcome === 'ALREADY_PRESENT') {
      return res.status(409).json({
        success: false,
        code: 'ALREADY_PRESENT',
        message: 'This student is already marked Present for the selected session.',
      });
    }

    return res.status(201).json({
      success: true,
      message: `Attendance corrected to Present for ${enrolled.student_name} (${enrolled.roll_number}).`,
      correction: {
        correction_id: result.correctionId,
        attendance_id: result.attendanceId,
        session_id: sessionId,
        student_id: studentId,
        previous_status: 'ABSENT',
        updated_status: 'PRESENT',
        reason,
        corrected_at: now,
      },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/professor/reports
 * Returns subject-wise reports, session-wise breakdowns, student summaries, and correction history
 * strictly scoped to subjects assigned to the authenticated professor.
 */
function getReports(req, res, next) {
  try {
    const db = getDb();
    const professorId = req.user.professor.professor_id;
    const subjectIdFilter = req.query.subjectId ? parseInt(req.query.subjectId, 10) : null;

    if (subjectIdFilter && !Number.isNaN(subjectIdFilter)) {
      const assigned = verifyProfessorAssignment(db, professorId, subjectIdFilter);
      if (!assigned) {
        return res.status(403).json({
          success: false,
          code: 'SUBJECT_NOT_ASSIGNED',
          message: 'Access denied. You cannot view reports for unassigned subjects.',
        });
      }
    }

    const subjects = db
      .prepare(
        `SELECT
           sub.subject_id,
           sub.subject_code,
           sub.subject_name,
           sub.semester,
           sub.section,
           (SELECT COUNT(*) FROM enrollments e WHERE e.subject_id = sub.subject_id) AS enrolled_count,
           (SELECT COUNT(*) FROM attendance_sessions s WHERE s.subject_id = sub.subject_id AND s.status = 'CLOSED') AS conducted_sessions
         FROM teaching_assignments ta
         JOIN subjects sub ON sub.subject_id = ta.subject_id
         WHERE ta.professor_id = ?
         ORDER BY sub.subject_code ASC`
      )
      .all(professorId);

    const sessionParams = [professorId];
    let sessionSql = `
      SELECT
        s.session_id,
        s.subject_id,
        sub.subject_code,
        sub.subject_name,
        s.started_at,
        s.ended_at,
        s.status,
        (SELECT COUNT(*) FROM enrollments e WHERE e.subject_id = s.subject_id) AS enrolled_count,
        (SELECT COUNT(*) FROM attendance a WHERE a.session_id = s.session_id AND a.status = 'PRESENT') AS present_count
      FROM attendance_sessions s
      JOIN subjects sub ON sub.subject_id = s.subject_id
      JOIN teaching_assignments ta ON ta.subject_id = s.subject_id AND ta.professor_id = ?
      WHERE s.status = 'CLOSED'
    `;
    if (subjectIdFilter && !Number.isNaN(subjectIdFilter)) {
      sessionSql += ' AND s.subject_id = ?';
      sessionParams.push(subjectIdFilter);
    }
    sessionSql += ' ORDER BY s.started_at DESC';
    const sessions = db.prepare(sessionSql).all(...sessionParams).map((sess) => ({
      ...sess,
      absent_count: Math.max(0, sess.enrolled_count - sess.present_count),
    }));

    const studentParams = [professorId];
    let studentSql = `
      SELECT
        st.student_id,
        st.roll_number,
        u.name AS student_name,
        sub.subject_id,
        sub.subject_code,
        sub.subject_name,
        COUNT(DISTINCT CASE WHEN s.status = 'CLOSED' THEN s.session_id END) AS conducted_count,
        COUNT(DISTINCT CASE WHEN s.status = 'CLOSED' AND a.status = 'PRESENT' THEN s.session_id END) AS attended_count
      FROM teaching_assignments ta
      JOIN subjects sub ON sub.subject_id = ta.subject_id
      JOIN enrollments e ON e.subject_id = sub.subject_id
      JOIN students st ON st.student_id = e.student_id
      JOIN users u ON u.user_id = st.user_id
      LEFT JOIN attendance_sessions s ON s.subject_id = sub.subject_id AND s.status = 'CLOSED'
      LEFT JOIN attendance a ON a.session_id = s.session_id AND a.student_id = st.student_id
      WHERE ta.professor_id = ?
    `;
    if (subjectIdFilter && !Number.isNaN(subjectIdFilter)) {
      studentSql += ' AND sub.subject_id = ?';
      studentParams.push(subjectIdFilter);
    }
    studentSql += ' GROUP BY st.student_id, sub.subject_id ORDER BY sub.subject_code ASC, st.roll_number ASC';

    const studentSummaries = db.prepare(studentSql).all(...studentParams).map((row) => ({
      ...row,
      ...calculateAttendanceMetrics(row.attended_count, row.conducted_count),
    }));

    const corrParams = [professorId];
    let corrSql = `
      SELECT
        acl.correction_id,
        acl.session_id,
        acl.previous_status,
        acl.updated_status,
        acl.reason,
        acl.corrected_at,
        sub.subject_id,
        sub.subject_code,
        sub.subject_name,
        st.roll_number,
        su.name AS student_name,
        pu.name AS professor_name,
        s.started_at AS session_started_at
      FROM attendance_correction_log acl
      JOIN teaching_assignments ta ON ta.subject_id = acl.subject_id AND ta.professor_id = ?
      JOIN subjects sub ON sub.subject_id = acl.subject_id
      JOIN students st ON st.student_id = acl.student_id
      JOIN users su ON su.user_id = st.user_id
      JOIN professors p ON p.professor_id = acl.professor_id
      JOIN users pu ON pu.user_id = p.user_id
      JOIN attendance_sessions s ON s.session_id = acl.session_id
    `;
    if (subjectIdFilter && !Number.isNaN(subjectIdFilter)) {
      corrSql += ' WHERE acl.subject_id = ?';
      corrParams.push(subjectIdFilter);
    }
    corrSql += ' ORDER BY acl.corrected_at DESC';
    const corrections = db.prepare(corrSql).all(...corrParams);

    return res.json({
      success: true,
      subjects,
      sessions,
      studentSummaries,
      corrections,
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getDashboard,
  getSubjects,
  getSubjectDetails,
  getSessions,
  startSession,
  getSessionDetails,
  refreshSessionQr,
  closeSession,
  getSessionRoster,
  submitManualCorrection,
  getReports,
};
