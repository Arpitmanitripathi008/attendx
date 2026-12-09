const { getDb } = require('../database/db');

/**
 * Verifies that the request has a valid authenticated server-side session
 * and that the user account is still ACTIVE in SQLite.
 * Attaches sanitized user + role profile to req.user.
 */
function requireAuth(req, res, next) {
  if (!req.session || !req.session.userId) {
    return res.status(401).json({
      success: false,
      code: 'UNAUTHENTICATED',
      message: 'Please log in to continue.',
    });
  }

  const db = getDb();
  const user = db
    .prepare(
      `SELECT user_id, name, email, role, account_status, created_at
       FROM users
       WHERE user_id = ?`
    )
    .get(req.session.userId);

  if (!user) {
    req.session.destroy(() => {});
    return res.status(401).json({
      success: false,
      code: 'UNAUTHENTICATED',
      message: 'Session invalid. Please log in again.',
    });
  }

  if (user.account_status !== 'ACTIVE') {
    return res.status(403).json({
      success: false,
      code: 'ACCOUNT_INACTIVE',
      message: 'Your account has been deactivated. Contact the administrator.',
    });
  }

  // Load role-specific profile from database (never trust client-supplied IDs)
  if (user.role === 'STUDENT') {
    const student = db
      .prepare(
        `SELECT student_id, roll_number, department, semester, section
         FROM students
         WHERE user_id = ?`
      )
      .get(user.user_id);

    if (!student) {
      return res.status(403).json({
        success: false,
        code: 'PROFILE_MISSING',
        message: 'Student academic profile is not configured.',
      });
    }
    user.student = student;
  } else if (user.role === 'PROFESSOR') {
    const professor = db
      .prepare(
        `SELECT professor_id, employee_code, department
         FROM professors
         WHERE user_id = ?`
      )
      .get(user.user_id);

    if (!professor) {
      return res.status(403).json({
        success: false,
        code: 'PROFILE_MISSING',
        message: 'Professor profile is not configured.',
      });
    }
    user.professor = professor;
  }

  req.user = user;
  return next();
}

/**
 * Restricts route access to one or more allowed roles ('STUDENT', 'PROFESSOR', 'ADMIN').
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        code: 'UNAUTHENTICATED',
        message: 'Authentication required.',
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        code: 'FORBIDDEN',
        message: 'You do not have permission to perform this action.',
      });
    }

    return next();
  };
}

module.exports = {
  requireAuth,
  requireRole,
};
