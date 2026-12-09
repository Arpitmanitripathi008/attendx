const bcrypt = require('bcrypt');
const { getDb } = require('../database/db');

/**
 * Authenticates a user by email and password, regenerates the session ID
 * to prevent session fixation, and stores userId + role in req.session.
 */
async function login(req, res, next) {
  try {
    const { email, password } = req.body || {};

    if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({
        success: false,
        code: 'INVALID_INPUT',
        message: 'Email and password are required.',
      });
    }

    const db = getDb();
    const user = db
      .prepare(
        `SELECT user_id, name, email, password_hash, role, account_status
         FROM users
         WHERE email = ?`
      )
      .get(email.trim());

    if (!user) {
      return res.status(401).json({
        success: false,
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      });
    }

    if (user.account_status !== 'ACTIVE') {
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_INACTIVE',
        message: 'This account is currently deactivated. Contact the administrator.',
      });
    }

    const passwordMatches = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatches) {
      return res.status(401).json({
        success: false,
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      });
    }

    // Regenerate session ID on login for security
    req.session.regenerate((err) => {
      if (err) {
        return next(err);
      }

      req.session.userId = user.user_id;
      req.session.role = user.role;

      req.session.save((saveErr) => {
        if (saveErr) {
          return next(saveErr);
        }

        const redirectMap = {
          STUDENT: '/student/dashboard.html',
          PROFESSOR: '/professor/dashboard.html',
          ADMIN: '/admin/dashboard.html',
        };

        return res.json({
          success: true,
          message: 'Login successful.',
          user: {
            user_id: user.user_id,
            name: user.name,
            email: user.email,
            role: user.role,
          },
          redirectTo: redirectMap[user.role] || '/login.html',
        });
      });
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Returns the currently authenticated user's profile (never includes password_hash).
 */
function getMe(req, res) {
  return res.json({
    success: true,
    user: req.user,
  });
}

/**
 * Logs out the current user by destroying the server-side session and clearing the cookie.
 */
function logout(req, res, next) {
  if (!req.session) {
    return res.json({ success: true, message: 'Logged out.' });
  }

  req.session.destroy((err) => {
    if (err) {
      return next(err);
    }
    res.clearCookie('attendx.sid');
    return res.json({
      success: true,
      message: 'You have been logged out.',
    });
  });
}

module.exports = {
  login,
  getMe,
  logout,
};
