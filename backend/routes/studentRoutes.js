const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const {
  getDashboard,
  getSubjects,
  getSubjectDetails,
  getHistory,
  scanQrAttendance,
} = require('../controllers/studentController');

const router = express.Router();

// All student routes require authentication and STUDENT role
router.use(requireAuth, requireRole('STUDENT'));

router.get('/dashboard', getDashboard);
router.get('/subjects', getSubjects);
router.get('/subjects/:subjectId', getSubjectDetails);
router.get('/history', getHistory);
router.post('/scan', scanQrAttendance);

module.exports = router;
