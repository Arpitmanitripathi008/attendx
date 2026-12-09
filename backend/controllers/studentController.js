const { getDb } = require('../database/db');
const { extractTokenFromScan, hashToken } = require('../utils/tokenUtils');
const { calculateAttendanceMetrics } = require('../utils/attendanceUtils');

/**
 * Helper to fetch subject-wise attendance metrics for one student.
 * Counts only CLOSED (finalized) sessions as conducted classes (C),
 * and counts effective PRESENT rows (QR or MANUAL_CORRECTION) as attended (A).
 */
function getStudentSubjectSummaries(db, studentId) {
  const rows = db
    .prepare(
      `SELECT
         sub.subject_id,
         sub.subject_code,
         sub.subject_name,
         sub.department,
         sub.semester,
         sub.section,
         COALESCE(GROUP_CONCAT(DISTINCT u.name), 'Unassigned') AS professor_name,
         COUNT(DISTINCT CASE WHEN s.status = 'CLOSED' THEN s.session_id END) AS conducted_count,
         COUNT(DISTINCT CASE WHEN s.status = 'CLOSED' AND a.status = 'PRESENT' THEN s.session_id END) AS attended_count
       FROM enrollments e
       JOIN subjects sub ON sub.subject_id = e.subject_id
       LEFT JOIN teaching_assignments ta ON ta.subject_id = sub.subject_id
       LEFT JOIN professors p ON p.professor_id = ta.professor_id
       LEFT JOIN users u ON u.user_id = p.user_id
       LEFT JOIN attendance_sessions s ON s.subject_id = sub.subject_id AND s.status = 'CLOSED'
       LEFT JOIN attendance a ON a.session_id = s.session_id AND a.student_id = e.student_id
       WHERE e.student_id = ?
       GROUP BY sub.subject_id
       ORDER BY sub.subject_code ASC`
    )
    .all(studentId);

  return rows.map((row) => {
    const metrics = calculateAttendanceMetrics(row.attended_count, row.conducted_count);
    return {
      subject_id: row.subject_id,
      subject_code: row.subject_code,
      subject_name: row.subject_name,
      department: row.department,
      semester: row.semester,
      section: row.section,
      professor_name: row.professor_name,
      ...metrics,
    };
  });
}

/**
 * GET /api/student/dashboard
 */
function getDashboard(req, res, next) {
  try {
    const db = getDb();
    const studentId = req.user.student.student_id;

    const subjects = getStudentSubjectSummaries(db, studentId);

    const totalConducted = subjects.reduce((sum, s) => sum + s.conducted, 0);
    const totalAttended = subjects.reduce((sum, s) => sum + s.attended, 0);
    const overall = calculateAttendanceMetrics(totalAttended, totalConducted);

    const recentActivity = db
      .prepare(
        `SELECT
           s.session_id,
           sub.subject_id,
           sub.subject_code,
           sub.subject_name,
           s.started_at,
           s.ended_at,
           COALESCE(a.status, 'ABSENT') AS effective_status,
           a.method,
           a.marked_at
         FROM enrollments e
         JOIN subjects sub ON sub.subject_id = e.subject_id
         JOIN attendance_sessions s ON s.subject_id = sub.subject_id
         LEFT JOIN attendance a ON a.session_id = s.session_id AND a.student_id = e.student_id
         WHERE e.student_id = ? AND s.status = 'CLOSED'
         ORDER BY s.started_at DESC
         LIMIT 8`
      )
      .all(studentId);

    return res.json({
      success: true,
      profile: {
        user_id: req.user.user_id,
        name: req.user.name,
        email: req.user.email,
        student_id: studentId,
        roll_number: req.user.student.roll_number,
        department: req.user.student.department,
        semester: req.user.student.semester,
        section: req.user.student.section,
      },
      overall,
      subjects,
      recentActivity,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/student/subjects
 */
function getSubjects(req, res, next) {
  try {
    const db = getDb();
    const studentId = req.user.student.student_id;
    const subjects = getStudentSubjectSummaries(db, studentId);

    return res.json({
      success: true,
      subjects,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/student/subjects/:subjectId
 */
function getSubjectDetails(req, res, next) {
  try {
    const db = getDb();
    const studentId = req.user.student.student_id;
    const subjectId = parseInt(req.params.subjectId, 10);

    if (Number.isNaN(subjectId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_SUBJECT_ID',
        message: 'Invalid subject ID.',
      });
    }

    // Verify enrollment
    const enrollment = db
      .prepare('SELECT enrollment_id FROM enrollments WHERE student_id = ? AND subject_id = ?')
      .get(studentId, subjectId);

    if (!enrollment) {
      return res.status(403).json({
        success: false,
        code: 'NOT_ENROLLED',
        message: 'You are not enrolled in this subject.',
      });
    }

    const subjects = getStudentSubjectSummaries(db, studentId);
    const subject = subjects.find((s) => s.subject_id === subjectId);

    const sessions = db
      .prepare(
        `SELECT
           s.session_id,
           s.started_at,
           s.ended_at,
           s.status AS session_status,
           s.notes,
           u.name AS professor_name,
           COALESCE(a.status, 'ABSENT') AS effective_status,
           a.method,
           a.marked_at,
           acl.correction_id,
           acl.reason AS correction_reason,
           acl.corrected_at
         FROM attendance_sessions s
         JOIN professors p ON p.professor_id = s.professor_id
         JOIN users u ON u.user_id = p.user_id
         LEFT JOIN attendance a ON a.session_id = s.session_id AND a.student_id = ?
         LEFT JOIN attendance_correction_log acl ON acl.attendance_id = a.attendance_id
         WHERE s.subject_id = ? AND s.status = 'CLOSED'
         ORDER BY s.started_at DESC`
      )
      .all(studentId, subjectId);

    return res.json({
      success: true,
      subject,
      sessions,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/student/history
 */
function getHistory(req, res, next) {
  try {
    const db = getDb();
    const studentId = req.user.student.student_id;
    const subjectIdFilter = req.query.subjectId ? parseInt(req.query.subjectId, 10) : null;
    const statusFilter = req.query.status ? String(req.query.status).toUpperCase() : null;

    let query = `
      SELECT
        s.session_id,
        sub.subject_id,
        sub.subject_code,
        sub.subject_name,
        s.started_at,
        s.ended_at,
        COALESCE(a.status, 'ABSENT') AS effective_status,
        a.method,
        a.marked_at,
        acl.correction_id,
        acl.reason AS correction_reason,
        acl.corrected_at
      FROM enrollments e
      JOIN subjects sub ON sub.subject_id = e.subject_id
      JOIN attendance_sessions s ON s.subject_id = sub.subject_id
      LEFT JOIN attendance a ON a.session_id = s.session_id AND a.student_id = e.student_id
      LEFT JOIN attendance_correction_log acl ON acl.attendance_id = a.attendance_id
      WHERE e.student_id = ? AND s.status = 'CLOSED'
    `;
    const params = [studentId];

    if (subjectIdFilter && !Number.isNaN(subjectIdFilter)) {
      query += ' AND sub.subject_id = ?';
      params.push(subjectIdFilter);
    }

    if (statusFilter === 'PRESENT' || statusFilter === 'ABSENT') {
      query += " AND COALESCE(a.status, 'ABSENT') = ?";
      params.push(statusFilter);
    }

    query += ' ORDER BY s.started_at DESC';

    const records = db.prepare(query).all(...params);
    const subjects = getStudentSubjectSummaries(db, studentId);

    return res.json({
      success: true,
      subjects,
      records,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/student/scan
 * Validates scanned QR token and records attendance atomically.
 */
function scanQrAttendance(req, res, next) {
  try {
    const db = getDb();
    const studentId = req.user.student.student_id;
    const rawInput = req.body && (req.body.token || req.body.qrContent);
    const rawToken = extractTokenFromScan(rawInput);

    if (!rawToken) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_QR',
        message: 'Invalid QR code. No attendance token was detected.',
      });
    }

    const tokenHash = hashToken(rawToken);

    const tokenRow = db
      .prepare(
        `SELECT
           qt.token_id,
           qt.session_id,
           qt.expires_at,
           qt.status AS token_status,
           s.subject_id,
           s.status AS session_status,
           sub.subject_code,
           sub.subject_name
         FROM qr_tokens qt
         JOIN attendance_sessions s ON s.session_id = qt.session_id
         JOIN subjects sub ON sub.subject_id = s.subject_id
         WHERE qt.token_hash = ?`
      )
      .get(tokenHash);

    if (!tokenRow) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_QR',
        message: 'Invalid QR code. Please scan the active QR code shown by your professor.',
      });
    }

    if (tokenRow.session_status !== 'ACTIVE') {
      return res.status(409).json({
        success: false,
        code: 'SESSION_CLOSED',
        message: 'This attendance session has already been closed.',
      });
    }

    const nowMs = Date.now();
    const expiresMs = new Date(tokenRow.expires_at).getTime();

    if (tokenRow.token_status !== 'ACTIVE' || Number.isNaN(expiresMs) || nowMs > expiresMs) {
      if (tokenRow.token_status === 'ACTIVE' && nowMs > expiresMs) {
        db.prepare("UPDATE qr_tokens SET status = 'EXPIRED' WHERE token_id = ?").run(tokenRow.token_id);
      }
      return res.status(410).json({
        success: false,
        code: 'TOKEN_EXPIRED',
        message: 'This QR code has expired. Please scan the currently displayed QR code.',
      });
    }

    // Check student enrollment in the session's subject
    const enrollment = db
      .prepare('SELECT enrollment_id FROM enrollments WHERE student_id = ? AND subject_id = ?')
      .get(studentId, tokenRow.subject_id);

    if (!enrollment) {
      return res.status(403).json({
        success: false,
        code: 'NOT_ENROLLED',
        message: `You are not enrolled in ${tokenRow.subject_code} (${tokenRow.subject_name}).`,
      });
    }

    // Perform duplicate check + insertion atomically inside a transaction
    const markedAt = new Date().toISOString();

    const recordTransaction = db.transaction(() => {
      // Re-verify session is still ACTIVE inside transaction
      const liveSession = db
        .prepare('SELECT status FROM attendance_sessions WHERE session_id = ?')
        .get(tokenRow.session_id);

      if (!liveSession || liveSession.status !== 'ACTIVE') {
        return { outcome: 'SESSION_CLOSED' };
      }

      const existing = db
        .prepare('SELECT attendance_id, status FROM attendance WHERE session_id = ? AND student_id = ?')
        .get(tokenRow.session_id, studentId);

      if (existing && existing.status === 'PRESENT') {
        return { outcome: 'DUPLICATE' };
      }

      if (existing && existing.status === 'ABSENT') {
        db.prepare(
          "UPDATE attendance SET status = 'PRESENT', method = 'QR', marked_at = ? WHERE attendance_id = ?"
        ).run(markedAt, existing.attendance_id);
        return { outcome: 'SUCCESS', attendanceId: existing.attendance_id };
      }

      const info = db
        .prepare(
          `INSERT INTO attendance (session_id, student_id, marked_at, status, method)
           VALUES (?, ?, ?, 'PRESENT', 'QR')`
        )
        .run(tokenRow.session_id, studentId, markedAt);

      return { outcome: 'SUCCESS', attendanceId: info.lastInsertRowid };
    });

    let txResult;
    try {
      txResult = recordTransaction();
    } catch (dbErr) {
      if (dbErr && dbErr.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_ATTENDANCE',
          message: 'Attendance has already been marked for this session.',
        });
      }
      throw dbErr;
    }

    if (txResult.outcome === 'SESSION_CLOSED') {
      return res.status(409).json({
        success: false,
        code: 'SESSION_CLOSED',
        message: 'This attendance session has already been closed.',
      });
    }

    if (txResult.outcome === 'DUPLICATE') {
      return res.status(409).json({
        success: false,
        code: 'DUPLICATE_ATTENDANCE',
        message: 'Attendance has already been marked for this session.',
      });
    }

    return res.status(201).json({
      success: true,
      code: 'ATTENDANCE_MARKED',
      message: `Attendance marked successfully for ${tokenRow.subject_code} – ${tokenRow.subject_name}.`,
      attendance: {
        attendance_id: txResult.attendanceId,
        session_id: tokenRow.session_id,
        subject_code: tokenRow.subject_code,
        subject_name: tokenRow.subject_name,
        marked_at: markedAt,
        status: 'PRESENT',
        method: 'QR',
      },
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getDashboard,
  getSubjects,
  getSubjectDetails,
  getHistory,
  scanQrAttendance,
};
