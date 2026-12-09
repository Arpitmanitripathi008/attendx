const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const {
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
} = require('../controllers/adminController');

const router = express.Router();

// All administrator routes require authentication and ADMIN role
router.use(requireAuth, requireRole('ADMIN'));

router.get('/dashboard', getDashboard);

router.get('/students', listStudents);
router.post('/students', createStudent);
router.put('/students/:studentId', updateStudent);

router.get('/professors', listProfessors);
router.post('/professors', createProfessor);
router.put('/professors/:professorId', updateProfessor);

router.patch('/users/:userId/status', toggleUserStatus);

router.get('/subjects', listSubjects);
router.post('/subjects', createSubject);
router.put('/subjects/:subjectId', updateSubject);

router.get('/assignments', listAssignments);
router.post('/assignments', createAssignment);
router.delete('/assignments/:assignmentId', deleteAssignment);

router.get('/enrollments', listEnrollments);
router.post('/enrollments', createEnrollment);
router.delete('/enrollments/:enrollmentId', deleteEnrollment);

router.get('/correction-audit', listCorrectionAudit);
router.get('/disputes/:correctionId', getDisputeDetail);
router.post('/disputes/:correctionId/review', submitDisputeReview);

module.exports = router;
