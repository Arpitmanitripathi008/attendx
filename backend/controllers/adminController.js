const bcrypt = require('bcrypt');
const { getDb } = require('../database/db');

const SALT_ROUNDS = 10;

/**
 * GET /api/admin/dashboard
 */
function getDashboard(req, res, next) {
  try {
    const db = getDb();

    const counts = {
      totalStudents: db.prepare('SELECT COUNT(*) AS c FROM students').get().c,
      totalProfessors: db.prepare('SELECT COUNT(*) AS c FROM professors').get().c,
      totalSubjects: db.prepare('SELECT COUNT(*) AS c FROM subjects').get().c,
      totalSessions: db.prepare('SELECT COUNT(*) AS c FROM attendance_sessions').get().c,
      totalCorrections: db.prepare('SELECT COUNT(*) AS c FROM attendance_correction_log').get().c,
      totalReviews: db.prepare('SELECT COUNT(*) AS c FROM correction_review_log').get().c,
    };

    const recentSessions = db
      .prepare(
        `SELECT
           s.session_id,
           sub.subject_code,
           sub.subject_name,
           pu.name AS professor_name,
           s.started_at,
           s.ended_at,
           s.status,
           (SELECT COUNT(*) FROM attendance a WHERE a.session_id = s.session_id AND a.status = 'PRESENT') AS present_count
         FROM attendance_sessions s
         JOIN subjects sub ON sub.subject_id = s.subject_id
         JOIN professors p ON p.professor_id = s.professor_id
         JOIN users pu ON pu.user_id = p.user_id
         ORDER BY s.started_at DESC
         LIMIT 6`
      )
      .all();

    const recentCorrections = db
      .prepare(
        `SELECT
           acl.correction_id,
           acl.session_id,
           acl.previous_status,
           acl.updated_status,
           acl.reason,
           acl.corrected_at,
           sub.subject_code,
           sub.subject_name,
           su.name AS student_name,
           st.roll_number,
           pu.name AS professor_name,
           (SELECT crl.decision FROM correction_review_log crl
            WHERE crl.correction_id = acl.correction_id
            ORDER BY crl.reviewed_at DESC, crl.review_id DESC LIMIT 1) AS latest_decision
         FROM attendance_correction_log acl
         JOIN subjects sub ON sub.subject_id = acl.subject_id
         JOIN students st ON st.student_id = acl.student_id
         JOIN users su ON su.user_id = st.user_id
         JOIN professors p ON p.professor_id = acl.professor_id
         JOIN users pu ON pu.user_id = p.user_id
         ORDER BY acl.corrected_at DESC
         LIMIT 6`
      )
      .all();

    return res.json({
      success: true,
      profile: {
        user_id: req.user.user_id,
        name: req.user.name,
        email: req.user.email,
        role: req.user.role,
      },
      counts,
      recentSessions,
      recentCorrections,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/admin/students
 */
function listStudents(req, res, next) {
  try {
    const db = getDb();
    const students = db
      .prepare(
        `SELECT
           st.student_id,
           u.user_id,
           u.name,
           u.email,
           u.account_status,
           u.created_at,
           st.roll_number,
           st.department,
           st.semester,
           st.section,
           (SELECT COUNT(*) FROM enrollments e WHERE e.student_id = st.student_id) AS enrolled_count
         FROM students st
         JOIN users u ON u.user_id = st.user_id
         ORDER BY st.roll_number ASC`
      )
      .all();

    return res.json({ success: true, students });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/admin/students
 */
async function createStudent(req, res, next) {
  try {
    const db = getDb();
    const {
      name,
      email,
      password,
      rollNumber,
      department = 'CSE',
      semester,
      section,
    } = req.body || {};

    const semNum = parseInt(semester, 10);
    if (
      !name ||
      !email ||
      !password ||
      !rollNumber ||
      Number.isNaN(semNum) ||
      semNum < 1 ||
      semNum > 8 ||
      !section
    ) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_INPUT',
        message: 'Name, email, password, roll number, valid semester (1-8), and section are required.',
      });
    }

    if (String(password).length < 6) {
      return res.status(400).json({
        success: false,
        code: 'WEAK_PASSWORD',
        message: 'Password must be at least 6 characters long.',
      });
    }

    const passwordHash = await bcrypt.hash(String(password), SALT_ROUNDS);

    const createTx = db.transaction(() => {
      const userRes = db
        .prepare(
          `INSERT INTO users (name, email, password_hash, role, account_status)
           VALUES (?, ?, ?, 'STUDENT', 'ACTIVE')`
        )
        .run(String(name).trim(), String(email).trim(), passwordHash);

      const studentRes = db
        .prepare(
          `INSERT INTO students (user_id, roll_number, department, semester, section)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(
          userRes.lastInsertRowid,
          String(rollNumber).trim(),
          String(department).trim(),
          semNum,
          String(section).trim().toUpperCase()
        );

      return { userId: userRes.lastInsertRowid, studentId: studentRes.lastInsertRowid };
    });

    let created;
    try {
      created = createTx();
    } catch (dbErr) {
      if (dbErr && dbErr.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_ACCOUNT',
          message: 'A user with this email or roll number already exists.',
        });
      }
      throw dbErr;
    }

    return res.status(201).json({
      success: true,
      message: 'Student account created successfully.',
      studentId: created.studentId,
      userId: created.userId,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PUT /api/admin/students/:studentId
 */
function updateStudent(req, res, next) {
  try {
    const db = getDb();
    const studentId = parseInt(req.params.studentId, 10);
    const { name, rollNumber, department, semester, section, accountStatus } = req.body || {};

    if (Number.isNaN(studentId)) {
      return res.status(400).json({ success: false, code: 'INVALID_ID', message: 'Invalid student ID.' });
    }

    const existing = db
      .prepare('SELECT student_id, user_id FROM students WHERE student_id = ?')
      .get(studentId);
    if (!existing) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Student not found.' });
    }

    const semNum = parseInt(semester, 10);
    if (!name || !rollNumber || !department || Number.isNaN(semNum) || semNum < 1 || semNum > 8 || !section) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_INPUT',
        message: 'Name, roll number, department, semester (1-8), and section are required.',
      });
    }

    const nextStatus = accountStatus === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';

    try {
      db.transaction(() => {
        db.prepare('UPDATE users SET name = ?, account_status = ? WHERE user_id = ?').run(
          String(name).trim(),
          nextStatus,
          existing.user_id
        );
        db.prepare(
          'UPDATE students SET roll_number = ?, department = ?, semester = ?, section = ? WHERE student_id = ?'
        ).run(
          String(rollNumber).trim(),
          String(department).trim(),
          semNum,
          String(section).trim().toUpperCase(),
          studentId
        );
      })();
    } catch (dbErr) {
      if (dbErr && dbErr.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_ROLL',
          message: 'Another student already uses this roll number.',
        });
      }
      throw dbErr;
    }

    return res.json({ success: true, message: 'Student details updated.' });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/admin/professors
 */
function listProfessors(req, res, next) {
  try {
    const db = getDb();
    const professors = db
      .prepare(
        `SELECT
           p.professor_id,
           u.user_id,
           u.name,
           u.email,
           u.account_status,
           u.created_at,
           p.employee_code,
           p.department,
           (SELECT COUNT(*) FROM teaching_assignments ta WHERE ta.professor_id = p.professor_id) AS assigned_count
         FROM professors p
         JOIN users u ON u.user_id = p.user_id
         ORDER BY u.name ASC`
      )
      .all();

    return res.json({ success: true, professors });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/admin/professors
 */
async function createProfessor(req, res, next) {
  try {
    const db = getDb();
    const { name, email, password, employeeCode, department = 'CSE' } = req.body || {};

    if (!name || !email || !password || !employeeCode) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_INPUT',
        message: 'Name, email, password, and employee code are required.',
      });
    }

    if (String(password).length < 6) {
      return res.status(400).json({
        success: false,
        code: 'WEAK_PASSWORD',
        message: 'Password must be at least 6 characters long.',
      });
    }

    const passwordHash = await bcrypt.hash(String(password), SALT_ROUNDS);

    let created;
    try {
      created = db.transaction(() => {
        const userRes = db
          .prepare(
            `INSERT INTO users (name, email, password_hash, role, account_status)
             VALUES (?, ?, ?, 'PROFESSOR', 'ACTIVE')`
          )
          .run(String(name).trim(), String(email).trim(), passwordHash);

        const profRes = db
          .prepare(
            `INSERT INTO professors (user_id, employee_code, department)
             VALUES (?, ?, ?)`
          )
          .run(userRes.lastInsertRowid, String(employeeCode).trim(), String(department).trim());

        return { userId: userRes.lastInsertRowid, professorId: profRes.lastInsertRowid };
      })();
    } catch (dbErr) {
      if (dbErr && dbErr.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_ACCOUNT',
          message: 'A professor with this email or employee code already exists.',
        });
      }
      throw dbErr;
    }

    return res.status(201).json({
      success: true,
      message: 'Professor account created successfully.',
      professorId: created.professorId,
      userId: created.userId,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PUT /api/admin/professors/:professorId
 */
function updateProfessor(req, res, next) {
  try {
    const db = getDb();
    const professorId = parseInt(req.params.professorId, 10);
    const { name, employeeCode, department, accountStatus } = req.body || {};

    if (Number.isNaN(professorId)) {
      return res.status(400).json({ success: false, code: 'INVALID_ID', message: 'Invalid professor ID.' });
    }

    const existing = db
      .prepare('SELECT professor_id, user_id FROM professors WHERE professor_id = ?')
      .get(professorId);
    if (!existing) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Professor not found.' });
    }

    if (!name || !employeeCode || !department) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_INPUT',
        message: 'Name, employee code, and department are required.',
      });
    }

    const nextStatus = accountStatus === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';

    try {
      db.transaction(() => {
        db.prepare('UPDATE users SET name = ?, account_status = ? WHERE user_id = ?').run(
          String(name).trim(),
          nextStatus,
          existing.user_id
        );
        db.prepare(
          'UPDATE professors SET employee_code = ?, department = ? WHERE professor_id = ?'
        ).run(String(employeeCode).trim(), String(department).trim(), professorId);
      })();
    } catch (dbErr) {
      if (dbErr && dbErr.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_CODE',
          message: 'Another professor already uses this employee code.',
        });
      }
      throw dbErr;
    }

    return res.json({ success: true, message: 'Professor details updated.' });
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/admin/users/:userId/status
 */
function toggleUserStatus(req, res, next) {
  try {
    const db = getDb();
    const userId = parseInt(req.params.userId, 10);
    const { accountStatus } = req.body || {};

    if (Number.isNaN(userId) || !['ACTIVE', 'INACTIVE'].includes(accountStatus)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_INPUT',
        message: 'Valid user ID and accountStatus (ACTIVE or INACTIVE) are required.',
      });
    }

    if (userId === req.user.user_id && accountStatus === 'INACTIVE') {
      return res.status(400).json({
        success: false,
        code: 'SELF_DEACTIVATION',
        message: 'You cannot deactivate your own active administrator account.',
      });
    }

    const info = db
      .prepare('UPDATE users SET account_status = ? WHERE user_id = ?')
      .run(accountStatus, userId);

    if (info.changes === 0) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'User not found.' });
    }

    return res.json({
      success: true,
      message: `Account status updated to ${accountStatus}.`,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/admin/subjects
 */
function listSubjects(req, res, next) {
  try {
    const db = getDb();
    const subjects = db
      .prepare(
        `SELECT
           sub.*,
           (SELECT GROUP_CONCAT(u.name, ', ')
            FROM teaching_assignments ta
            JOIN professors p ON p.professor_id = ta.professor_id
            JOIN users u ON u.user_id = p.user_id
            WHERE ta.subject_id = sub.subject_id) AS assigned_professors,
           (SELECT COUNT(*) FROM enrollments e WHERE e.subject_id = sub.subject_id) AS enrolled_count,
           (SELECT COUNT(*) FROM attendance_sessions s WHERE s.subject_id = sub.subject_id) AS session_count
         FROM subjects sub
         ORDER BY sub.subject_code ASC`
      )
      .all();

    return res.json({ success: true, subjects });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/admin/subjects
 */
function createSubject(req, res, next) {
  try {
    const db = getDb();
    const { subjectCode, subjectName, department = 'CSE', semester, section = 'A' } = req.body || {};
    const semNum = parseInt(semester, 10);

    if (!subjectCode || !subjectName || Number.isNaN(semNum) || semNum < 1 || semNum > 8 || !section) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_INPUT',
        message: 'Subject code, subject name, semester (1-8), and section are required.',
      });
    }

    try {
      const info = db
        .prepare(
          `INSERT INTO subjects (subject_code, subject_name, department, semester, section)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(
          String(subjectCode).trim().toUpperCase(),
          String(subjectName).trim(),
          String(department).trim(),
          semNum,
          String(section).trim().toUpperCase()
        );

      return res.status(201).json({
        success: true,
        message: 'Subject created successfully.',
        subjectId: info.lastInsertRowid,
      });
    } catch (dbErr) {
      if (dbErr && dbErr.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_SUBJECT',
          message: 'A subject with this subject code already exists.',
        });
      }
      throw dbErr;
    }
  } catch (err) {
    return next(err);
  }
}

/**
 * PUT /api/admin/subjects/:subjectId
 */
function updateSubject(req, res, next) {
  try {
    const db = getDb();
    const subjectId = parseInt(req.params.subjectId, 10);
    const { subjectCode, subjectName, department = 'CSE', semester, section = 'A' } = req.body || {};
    const semNum = parseInt(semester, 10);

    if (
      Number.isNaN(subjectId) ||
      !subjectCode ||
      !subjectName ||
      Number.isNaN(semNum) ||
      semNum < 1 ||
      semNum > 8 ||
      !section
    ) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_INPUT',
        message: 'Valid subject details are required.',
      });
    }

    try {
      const info = db
        .prepare(
          `UPDATE subjects
           SET subject_code = ?, subject_name = ?, department = ?, semester = ?, section = ?
           WHERE subject_id = ?`
        )
        .run(
          String(subjectCode).trim().toUpperCase(),
          String(subjectName).trim(),
          String(department).trim(),
          semNum,
          String(section).trim().toUpperCase(),
          subjectId
        );

      if (info.changes === 0) {
        return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Subject not found.' });
      }

      return res.json({ success: true, message: 'Subject updated successfully.' });
    } catch (dbErr) {
      if (dbErr && dbErr.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_SUBJECT',
          message: 'Another subject already uses this subject code.',
        });
      }
      throw dbErr;
    }
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/admin/assignments
 */
function listAssignments(req, res, next) {
  try {
    const db = getDb();
    const assignments = db
      .prepare(
        `SELECT
           ta.assignment_id,
           ta.professor_id,
           ta.subject_id,
           ta.section,
           ta.created_at,
           pu.name AS professor_name,
           pu.email AS professor_email,
           p.employee_code,
           sub.subject_code,
           sub.subject_name,
           sub.semester
         FROM teaching_assignments ta
         JOIN professors p ON p.professor_id = ta.professor_id
         JOIN users pu ON pu.user_id = p.user_id
         JOIN subjects sub ON sub.subject_id = ta.subject_id
         ORDER BY sub.subject_code ASC, pu.name ASC`
      )
      .all();

    return res.json({ success: true, assignments });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/admin/assignments
 */
function createAssignment(req, res, next) {
  try {
    const db = getDb();
    const professorId = parseInt(req.body && req.body.professorId, 10);
    const subjectId = parseInt(req.body && req.body.subjectId, 10);
    const section = req.body && req.body.section ? String(req.body.section).trim().toUpperCase() : 'A';

    if (Number.isNaN(professorId) || Number.isNaN(subjectId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_INPUT',
        message: 'Professor and subject are required.',
      });
    }

    try {
      const info = db
        .prepare(
          `INSERT INTO teaching_assignments (professor_id, subject_id, section)
           VALUES (?, ?, ?)`
        )
        .run(professorId, subjectId, section);

      return res.status(201).json({
        success: true,
        message: 'Professor assigned to subject successfully.',
        assignmentId: info.lastInsertRowid,
      });
    } catch (dbErr) {
      if (dbErr && dbErr.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_ASSIGNMENT',
          message: 'This professor is already assigned to the selected subject.',
        });
      }
      if (dbErr && dbErr.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
        return res.status(400).json({
          success: false,
          code: 'INVALID_REFERENCE',
          message: 'Selected professor or subject does not exist.',
        });
      }
      throw dbErr;
    }
  } catch (err) {
    return next(err);
  }
}

/**
 * DELETE /api/admin/assignments/:assignmentId
 */
function deleteAssignment(req, res, next) {
  try {
    const db = getDb();
    const assignmentId = parseInt(req.params.assignmentId, 10);
    if (Number.isNaN(assignmentId)) {
      return res.status(400).json({ success: false, code: 'INVALID_ID', message: 'Invalid assignment ID.' });
    }

    const info = db
      .prepare('DELETE FROM teaching_assignments WHERE assignment_id = ?')
      .run(assignmentId);
    if (info.changes === 0) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Assignment not found.' });
    }

    return res.json({ success: true, message: 'Teaching assignment removed.' });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/admin/enrollments
 */
function listEnrollments(req, res, next) {
  try {
    const db = getDb();
    const subjectId = req.query.subjectId ? parseInt(req.query.subjectId, 10) : null;
    const studentId = req.query.studentId ? parseInt(req.query.studentId, 10) : null;

    let sql = `
      SELECT
        e.enrollment_id,
        e.student_id,
        e.subject_id,
        e.academic_year,
        e.created_at,
        st.roll_number,
        st.semester,
        st.section,
        su.name AS student_name,
        sub.subject_code,
        sub.subject_name
      FROM enrollments e
      JOIN students st ON st.student_id = e.student_id
      JOIN users su ON su.user_id = st.user_id
      JOIN subjects sub ON sub.subject_id = e.subject_id
      WHERE 1=1
    `;
    const params = [];

    if (subjectId && !Number.isNaN(subjectId)) {
      sql += ' AND e.subject_id = ?';
      params.push(subjectId);
    }
    if (studentId && !Number.isNaN(studentId)) {
      sql += ' AND e.student_id = ?';
      params.push(studentId);
    }

    sql += ' ORDER BY sub.subject_code ASC, st.roll_number ASC';

    const enrollments = db.prepare(sql).all(...params);
    return res.json({ success: true, enrollments });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/admin/enrollments
 */
function createEnrollment(req, res, next) {
  try {
    const db = getDb();
    const studentId = parseInt(req.body && req.body.studentId, 10);
    const subjectId = parseInt(req.body && req.body.subjectId, 10);
    const academicYear =
      req.body && req.body.academicYear ? String(req.body.academicYear).trim() : '2026-27';

    if (Number.isNaN(studentId) || Number.isNaN(subjectId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_INPUT',
        message: 'Student and subject are required.',
      });
    }

    try {
      const info = db
        .prepare(
          `INSERT INTO enrollments (student_id, subject_id, academic_year)
           VALUES (?, ?, ?)`
        )
        .run(studentId, subjectId, academicYear);

      return res.status(201).json({
        success: true,
        message: 'Student enrolled in subject successfully.',
        enrollmentId: info.lastInsertRowid,
      });
    } catch (dbErr) {
      if (dbErr && dbErr.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_ENROLLMENT',
          message: 'This student is already enrolled in the selected subject.',
        });
      }
      if (dbErr && dbErr.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
        return res.status(400).json({
          success: false,
          code: 'INVALID_REFERENCE',
          message: 'Selected student or subject does not exist.',
        });
      }
      throw dbErr;
    }
  } catch (err) {
    return next(err);
  }
}

/**
 * DELETE /api/admin/enrollments/:enrollmentId
 */
function deleteEnrollment(req, res, next) {
  try {
    const db = getDb();
    const enrollmentId = parseInt(req.params.enrollmentId, 10);
    if (Number.isNaN(enrollmentId)) {
      return res.status(400).json({ success: false, code: 'INVALID_ID', message: 'Invalid enrollment ID.' });
    }

    const info = db.prepare('DELETE FROM enrollments WHERE enrollment_id = ?').run(enrollmentId);
    if (info.changes === 0) {
      return res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Enrollment not found.' });
    }

    return res.json({ success: true, message: 'Enrollment removed.' });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/admin/correction-audit
 * Read-only audit inspection with filters by subject, professor, student, review status, or search text.
 */
function listCorrectionAudit(req, res, next) {
  try {
    const db = getDb();
    const subjectId = req.query.subjectId ? parseInt(req.query.subjectId, 10) : null;
    const professorId = req.query.professorId ? parseInt(req.query.professorId, 10) : null;
    const decision = req.query.decision ? String(req.query.decision).toUpperCase() : null;
    const search = req.query.search ? String(req.query.search).trim().toLowerCase() : '';

    let sql = `
      SELECT
        acl.correction_id,
        acl.attendance_id,
        acl.session_id,
        acl.previous_status,
        acl.updated_status,
        acl.reason,
        acl.corrected_at,
        sub.subject_id,
        sub.subject_code,
        sub.subject_name,
        st.student_id,
        st.roll_number,
        su.name AS student_name,
        p.professor_id,
        pu.name AS professor_name,
        s.started_at AS session_started_at,
        (SELECT crl.decision FROM correction_review_log crl
         WHERE crl.correction_id = acl.correction_id
         ORDER BY crl.reviewed_at DESC, crl.review_id DESC LIMIT 1) AS latest_decision,
        (SELECT crl.review_note FROM correction_review_log crl
         WHERE crl.correction_id = acl.correction_id
         ORDER BY crl.reviewed_at DESC, crl.review_id DESC LIMIT 1) AS latest_review_note,
        (SELECT crl.reviewed_at FROM correction_review_log crl
         WHERE crl.correction_id = acl.correction_id
         ORDER BY crl.reviewed_at DESC, crl.review_id DESC LIMIT 1) AS latest_reviewed_at,
        (SELECT COUNT(*) FROM correction_review_log crl
         WHERE crl.correction_id = acl.correction_id) AS review_count
      FROM attendance_correction_log acl
      JOIN subjects sub ON sub.subject_id = acl.subject_id
      JOIN students st ON st.student_id = acl.student_id
      JOIN users su ON su.user_id = st.user_id
      JOIN professors p ON p.professor_id = acl.professor_id
      JOIN users pu ON pu.user_id = p.user_id
      JOIN attendance_sessions s ON s.session_id = acl.session_id
      WHERE 1=1
    `;
    const params = [];

    if (subjectId && !Number.isNaN(subjectId)) {
      sql += ' AND acl.subject_id = ?';
      params.push(subjectId);
    }
    if (professorId && !Number.isNaN(professorId)) {
      sql += ' AND acl.professor_id = ?';
      params.push(professorId);
    }

    sql += ' ORDER BY acl.corrected_at DESC';

    let rows = db.prepare(sql).all(...params);

    if (decision === 'UNREVIEWED') {
      rows = rows.filter((r) => !r.latest_decision);
    } else if (['ACCEPTED', 'REJECTED', 'FURTHER_REVIEW_REQUIRED'].includes(decision)) {
      rows = rows.filter((r) => r.latest_decision === decision);
    }

    if (search) {
      rows = rows.filter(
        (r) =>
          r.student_name.toLowerCase().includes(search) ||
          r.roll_number.toLowerCase().includes(search) ||
          r.professor_name.toLowerCase().includes(search) ||
          r.subject_code.toLowerCase().includes(search) ||
          r.reason.toLowerCase().includes(search)
      );
    }

    return res.json({ success: true, corrections: rows });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/admin/disputes/:correctionId
 */
function getDisputeDetail(req, res, next) {
  try {
    const db = getDb();
    const correctionId = parseInt(req.params.correctionId, 10);
    if (Number.isNaN(correctionId)) {
      return res.status(400).json({ success: false, code: 'INVALID_ID', message: 'Invalid correction ID.' });
    }

    const correction = db
      .prepare(
        `SELECT
           acl.*,
           sub.subject_code,
           sub.subject_name,
           st.roll_number,
           su.name AS student_name,
           pu.name AS professor_name,
           s.started_at AS session_started_at,
           s.status AS session_status
         FROM attendance_correction_log acl
         JOIN subjects sub ON sub.subject_id = acl.subject_id
         JOIN students st ON st.student_id = acl.student_id
         JOIN users su ON su.user_id = st.user_id
         JOIN professors p ON p.professor_id = acl.professor_id
         JOIN users pu ON pu.user_id = p.user_id
         JOIN attendance_sessions s ON s.session_id = acl.session_id
         WHERE acl.correction_id = ?`
      )
      .get(correctionId);

    if (!correction) {
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'Correction audit record not found.',
      });
    }

    const reviews = db
      .prepare(
        `SELECT
           crl.review_id,
           crl.correction_id,
           crl.decision,
           crl.review_note,
           crl.reviewed_at,
           au.name AS admin_name
         FROM correction_review_log crl
         JOIN users au ON au.user_id = crl.admin_id
         WHERE crl.correction_id = ?
         ORDER BY crl.reviewed_at DESC, crl.review_id DESC`
      )
      .all(correctionId);

    return res.json({
      success: true,
      correction,
      reviews,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/admin/disputes/:correctionId/review
 * Appends a separate administrator review decision without mutating the original correction log.
 */
function submitDisputeReview(req, res, next) {
  try {
    const db = getDb();
    const correctionId = parseInt(req.params.correctionId, 10);
    const adminId = req.user.user_id;
    const decision = req.body && String(req.body.decision).toUpperCase();
    const reviewNote =
      req.body && typeof req.body.reviewNote === 'string' ? req.body.reviewNote.trim() : '';

    if (Number.isNaN(correctionId)) {
      return res.status(400).json({ success: false, code: 'INVALID_ID', message: 'Invalid correction ID.' });
    }

    if (!['ACCEPTED', 'REJECTED', 'FURTHER_REVIEW_REQUIRED'].includes(decision)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_DECISION',
        message: 'Decision must be ACCEPTED, REJECTED, or FURTHER_REVIEW_REQUIRED.',
      });
    }

    if (!reviewNote) {
      return res.status(400).json({
        success: false,
        code: 'NOTE_REQUIRED',
        message: 'A review note is required when recording a dispute decision.',
      });
    }

    const exists = db
      .prepare('SELECT correction_id FROM attendance_correction_log WHERE correction_id = ?')
      .get(correctionId);
    if (!exists) {
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'Correction audit record not found.',
      });
    }

    const reviewedAt = new Date().toISOString();
    const info = db
      .prepare(
        `INSERT INTO correction_review_log (correction_id, admin_id, decision, review_note, reviewed_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(correctionId, adminId, decision, reviewNote, reviewedAt);

    return res.status(201).json({
      success: true,
      message: 'Dispute review decision saved to immutable review log.',
      review: {
        review_id: info.lastInsertRowid,
        correction_id: correctionId,
        admin_id: adminId,
        decision,
        review_note: reviewNote,
        reviewed_at: reviewedAt,
      },
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getDashboard,
  listStudents,
  createStudent,
  updateStudent,
  listProfessors,
  createProfessor,
  updateProfessor,
  toggleUserStatus,
  listSubjects,
  createSubject,
  updateSubject,
  listAssignments,
  createAssignment,
  deleteAssignment,
  listEnrollments,
  createEnrollment,
  deleteEnrollment,
  listCorrectionAudit,
  getDisputeDetail,
  submitDisputeReview,
};
