const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const {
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
} = require('../controllers/professorController');

const router = express.Router();

// All professor routes require authentication and PROFESSOR role
router.use(requireAuth, requireRole('PROFESSOR'));

router.get('/dashboard', getDashboard);
router.get('/subjects', getSubjects);
router.get('/subjects/:subjectId', getSubjectDetails);
router.get('/sessions', getSessions);
router.post('/sessions', startSession);
router.get('/sessions/:sessionId', getSessionDetails);
router.post('/sessions/:sessionId/refresh-qr', refreshSessionQr);
router.post('/sessions/:sessionId/close', closeSession);
router.get('/sessions/:sessionId/roster', getSessionRoster);
router.post('/sessions/:sessionId/manual-correction', submitManualCorrection);
router.get('/reports', getReports);

module.exports = router;
