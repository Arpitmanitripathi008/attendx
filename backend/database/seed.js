const fs = require('fs');
const bcrypt = require('bcrypt');
const config = require('../config/env');
const { getDb, closeDb } = require('./db');
const { hashToken, generateRawToken } = require('../utils/tokenUtils');

const SALT_ROUNDS = 10;

/**
 * Seeds the database with controlled demo data aligned with the AttendX report.
 * If users already exist and force=false, it leaves existing data untouched.
 */
function seedDatabase(db, { force = false } = {}) {
  const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  if (userCount > 0 && !force) {
    return { seeded: false, message: 'Database already contains data.' };
  }

  const runSeed = db.transaction(() => {
    if (force) {
      db.exec(`
        DELETE FROM correction_review_log;
        DELETE FROM attendance_correction_log;
        DELETE FROM attendance;
        DELETE FROM qr_tokens;
        DELETE FROM attendance_sessions;
        DELETE FROM teaching_assignments;
        DELETE FROM enrollments;
        DELETE FROM subjects;
        DELETE FROM students;
        DELETE FROM professors;
        DELETE FROM http_sessions;
        DELETE FROM users;
      `);
    }

    const studentPassHash = bcrypt.hashSync('Student@123', SALT_ROUNDS);
    const profPassHash = bcrypt.hashSync('Prof@123', SALT_ROUNDS);
    const adminPassHash = bcrypt.hashSync('Admin@123', SALT_ROUNDS);

    const insertUser = db.prepare(
      `INSERT INTO users (name, email, password_hash, role, account_status)
       VALUES (?, ?, ?, ?, 'ACTIVE')`
    );

    const insertStudent = db.prepare(
      `INSERT INTO students (user_id, roll_number, department, semester, section)
       VALUES (?, ?, ?, ?, ?)`
    );

    const insertProfessor = db.prepare(
      `INSERT INTO professors (user_id, employee_code, department)
       VALUES (?, ?, ?)`
    );

    // 1. Admin Account
    const adminUserId = insertUser.run(
      'Academic Administrator',
      'admin@attendx.edu',
      adminPassHash,
      'ADMIN'
    ).lastInsertRowid;

    // 2. Professors
    const prof1UserId = insertUser.run(
      'Mr. Srinath Dwivedi',
      'srinath.prof@attendx.edu',
      profPassHash,
      'PROFESSOR'
    ).lastInsertRowid;
    const prof1Id = insertProfessor.run(prof1UserId, 'PROF-CSE-01', 'CSE').lastInsertRowid;

    const prof2UserId = insertUser.run(
      'Dr. Meera Nair',
      'meera.prof@attendx.edu',
      profPassHash,
      'PROFESSOR'
    ).lastInsertRowid;
    const prof2Id = insertProfessor.run(prof2UserId, 'PROF-CSE-02', 'CSE').lastInsertRowid;

    // 3. Students (Report authors + demo classmates)
    const studentDefs = [
      {
        name: 'Arpit Mani Tripathi',
        email: 'arpit.student@attendx.edu',
        roll: '2501660100038',
        dept: 'CSE',
        sem: 4,
        sec: 'A',
      },
      {
        name: 'Ansh Tiwari',
        email: 'ansh.student@attendx.edu',
        roll: '2501660100028',
        dept: 'CSE',
        sem: 4,
        sec: 'A',
      },
      {
        name: 'Anubhav Mishra',
        email: 'anubhav.student@attendx.edu',
        roll: '2501660100031',
        dept: 'CSE',
        sem: 4,
        sec: 'A',
      },
      {
        name: 'Priya Verma',
        email: 'priya.student@attendx.edu',
        roll: '2501660100045',
        dept: 'CSE',
        sem: 4,
        sec: 'A',
      },
      {
        name: 'Sneha Gupta',
        email: 'sneha.student@attendx.edu',
        roll: '2501660100052',
        dept: 'CSE',
        sem: 4,
        sec: 'A',
      },
      {
        name: 'Rohan Yadav',
        email: 'rohan.student@attendx.edu',
        roll: '2501660100049',
        dept: 'CSE',
        sem: 4,
        sec: 'B',
      },
    ];

    const studentIds = {};
    for (const s of studentDefs) {
      const uid = insertUser.run(s.name, s.email, studentPassHash, 'STUDENT').lastInsertRowid;
      const sid = insertStudent.run(uid, s.roll, s.dept, s.sem, s.sec).lastInsertRowid;
      studentIds[s.roll] = sid;
    }

    // 4. Subjects
    const insertSubject = db.prepare(
      `INSERT INTO subjects (subject_code, subject_name, department, semester, section)
       VALUES (?, ?, ?, ?, ?)`
    );

    const cs401Id = insertSubject.run('CS401', 'Data Structures & Algorithms', 'CSE', 4, 'A').lastInsertRowid;
    const cs402Id = insertSubject.run('CS402', 'Database Management Systems', 'CSE', 4, 'A').lastInsertRowid;
    const cs403Id = insertSubject.run('CS403', 'Operating Systems', 'CSE', 4, 'A').lastInsertRowid;
    const cs404Id = insertSubject.run('CS404', 'Computer Networks', 'CSE', 4, 'A').lastInsertRowid;
    const cs405Id = insertSubject.run('CS405', 'Software Engineering Lab', 'CSE', 4, 'B').lastInsertRowid;

    // 5. Teaching Assignments
    const insertAssign = db.prepare(
      `INSERT INTO teaching_assignments (professor_id, subject_id, section)
       VALUES (?, ?, ?)`
    );
    insertAssign.run(prof1Id, cs401Id, 'A');
    insertAssign.run(prof1Id, cs402Id, 'A');
    insertAssign.run(prof2Id, cs403Id, 'A');
    insertAssign.run(prof2Id, cs404Id, 'A');
    insertAssign.run(prof2Id, cs405Id, 'B');

    // 6. Enrollments (Section A students enrolled in CS401-CS404; Rohan in CS405)
    const insertEnroll = db.prepare(
      `INSERT INTO enrollments (student_id, subject_id, academic_year)
       VALUES (?, ?, '2026-27')`
    );

    const secARolls = [
      '2501660100038',
      '2501660100028',
      '2501660100031',
      '2501660100045',
      '2501660100052',
    ];

    for (const roll of secARolls) {
      const sid = studentIds[roll];
      insertEnroll.run(sid, cs401Id);
      insertEnroll.run(sid, cs402Id);
      insertEnroll.run(sid, cs403Id);
      insertEnroll.run(sid, cs404Id);
    }
    // Rohan (Section B) is enrolled in CS405 only (great for testing "not enrolled" in CS401!)
    insertEnroll.run(studentIds['2501660100049'], cs405Id);

    // 7. Historical Finalized Sessions & Attendance
    const insertSession = db.prepare(
      `INSERT INTO attendance_sessions (subject_id, professor_id, started_at, ended_at, status, notes)
       VALUES (?, ?, ?, ?, 'CLOSED', ?)`
    );
    const insertToken = db.prepare(
      `INSERT INTO qr_tokens (session_id, token_hash, created_at, expires_at, status)
       VALUES (?, ?, ?, ?, 'EXPIRED')`
    );
    const insertAttendance = db.prepare(
      `INSERT INTO attendance (session_id, student_id, marked_at, status, method)
       VALUES (?, ?, ?, 'PRESENT', ?)`
    );

    const daysAgoIso = (daysAgo, hour = 10, min = 0) => {
      const d = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
      d.setUTCHours(hour, min, 0, 0);
      return d.toISOString();
    };

    // Create 5 closed sessions for CS401 (Prof 1)
    const cs401Sessions = [];
    for (let i = 0; i < 5; i += 1) {
      const start = daysAgoIso(12 - i * 2, 9, 0);
      const end = daysAgoIso(12 - i * 2, 9, 50);
      const sessId = insertSession.run(
        cs401Id,
        prof1Id,
        start,
        end,
        `Lecture ${i + 1}: Core Trees & Graphs`
      ).lastInsertRowid;
      insertToken.run(sessId, hashToken(generateRawToken()), start, end);
      cs401Sessions.push({ sessId, start });
    }

    // Create 4 closed sessions for CS402 (Prof 1)
    const cs402Sessions = [];
    for (let i = 0; i < 4; i += 1) {
      const start = daysAgoIso(10 - i * 2, 11, 0);
      const end = daysAgoIso(10 - i * 2, 11, 50);
      const sessId = insertSession.run(
        cs402Id,
        prof1Id,
        start,
        end,
        `Lecture ${i + 1}: Relational Algebra & SQL`
      ).lastInsertRowid;
      insertToken.run(sessId, hashToken(generateRawToken()), start, end);
      cs402Sessions.push({ sessId, start });
    }

    // Create 5 closed sessions for CS403 (Prof 2)
    const cs403Sessions = [];
    for (let i = 0; i < 5; i += 1) {
      const start = daysAgoIso(11 - i * 2, 14, 0);
      const end = daysAgoIso(11 - i * 2, 14, 50);
      const sessId = insertSession.run(
        cs403Id,
        prof2Id,
        start,
        end,
        `Lecture ${i + 1}: Process Scheduling`
      ).lastInsertRowid;
      insertToken.run(sessId, hashToken(generateRawToken()), start, end);
      cs403Sessions.push({ sessId, start });
    }
    // Note: CS404 has 0 conducted sessions so students see "N/A" cleanly!

    // Attendance patterns:
    // Arpit (2501660100038): CS401 = 4/5 (80%), CS402 = 4/4 (100% incl 1 manual correction), CS403 = 3/5 (60% -> needs 3 classes!)
    for (let i = 0; i < 4; i += 1) {
      insertAttendance.run(cs401Sessions[i].sessId, studentIds['2501660100038'], cs401Sessions[i].start, 'QR');
    }
    for (let i = 0; i < 3; i += 1) {
      insertAttendance.run(cs402Sessions[i].sessId, studentIds['2501660100038'], cs402Sessions[i].start, 'QR');
    }
    // Session 4 of CS402 was manually corrected for Arpit
    const arpitCorrectedAttId = insertAttendance.run(
      cs402Sessions[3].sessId,
      studentIds['2501660100038'],
      daysAgoIso(4, 11, 55),
      'MANUAL_CORRECTION'
    ).lastInsertRowid;

    for (let i = 0; i < 3; i += 1) {
      insertAttendance.run(cs403Sessions[i].sessId, studentIds['2501660100038'], cs403Sessions[i].start, 'QR');
    }

    // Ansh (2501660100028): CS401 = 5/5, CS402 = 3/4, CS403 = 4/5
    for (const s of cs401Sessions) {
      insertAttendance.run(s.sessId, studentIds['2501660100028'], s.start, 'QR');
    }
    for (let i = 0; i < 3; i += 1) {
      insertAttendance.run(cs402Sessions[i].sessId, studentIds['2501660100028'], cs402Sessions[i].start, 'QR');
    }
    for (let i = 0; i < 4; i += 1) {
      insertAttendance.run(cs403Sessions[i].sessId, studentIds['2501660100028'], cs403Sessions[i].start, 'QR');
    }

    // Anubhav (2501660100031): CS401 = 3/5, CS402 = 4/4, CS403 = 4/5 (with 1 manual correction)
    for (let i = 0; i < 3; i += 1) {
      insertAttendance.run(cs401Sessions[i].sessId, studentIds['2501660100031'], cs401Sessions[i].start, 'QR');
    }
    for (const s of cs402Sessions) {
      insertAttendance.run(s.sessId, studentIds['2501660100031'], s.start, 'QR');
    }
    for (let i = 0; i < 3; i += 1) {
      insertAttendance.run(cs403Sessions[i].sessId, studentIds['2501660100031'], cs403Sessions[i].start, 'QR');
    }
    const anubhavCorrectedAttId = insertAttendance.run(
      cs403Sessions[3].sessId,
      studentIds['2501660100031'],
      daysAgoIso(5, 14, 52),
      'MANUAL_CORRECTION'
    ).lastInsertRowid;

    // Priya & Sneha
    for (let i = 0; i < 4; i += 1) {
      insertAttendance.run(cs401Sessions[i].sessId, studentIds['2501660100045'], cs401Sessions[i].start, 'QR');
      insertAttendance.run(cs402Sessions[i].sessId, studentIds['2501660100045'], cs402Sessions[i].start, 'QR');
    }
    for (let i = 0; i < 2; i += 1) {
      insertAttendance.run(cs401Sessions[i].sessId, studentIds['2501660100052'], cs401Sessions[i].start, 'QR');
      insertAttendance.run(cs403Sessions[i].sessId, studentIds['2501660100052'], cs403Sessions[i].start, 'QR');
    }

    // 8. Seed immutable correction logs + 1 admin review log
    const insertCorrection = db.prepare(
      `INSERT INTO attendance_correction_log
       (attendance_id, professor_id, student_id, subject_id, session_id, previous_status, updated_status, reason, corrected_at)
       VALUES (?, ?, ?, ?, ?, 'ABSENT', 'PRESENT', ?, ?)`
    );

    const corr1Id = insertCorrection.run(
      arpitCorrectedAttId,
      prof1Id,
      studentIds['2501660100038'],
      cs402Id,
      cs402Sessions[3].sessId,
      'Student was physically present in room; campus Wi-Fi dropped right before QR scan.',
      daysAgoIso(4, 11, 55)
    ).lastInsertRowid;

    insertCorrection.run(
      anubhavCorrectedAttId,
      prof2Id,
      studentIds['2501660100031'],
      cs403Id,
      cs403Sessions[3].sessId,
      'Student phone camera froze during the 20-second QR refresh window; verified presence in class.',
      daysAgoIso(5, 14, 52)
    );

    db.prepare(
      `INSERT INTO correction_review_log (correction_id, admin_id, decision, review_note, reviewed_at)
       VALUES (?, ?, 'ACCEPTED', ?, ?)`
    ).run(
      corr1Id,
      adminUserId,
      'Verified session timing and professor note; manual correction accepted.',
      daysAgoIso(3, 16, 15)
    );
  });

  runSeed();
  return { seeded: true, message: 'AttendX demo data seeded successfully.' };
}

// Allow running directly via `node backend/database/seed.js [--reset]`
if (require.main === module) {
  const force = process.argv.includes('--reset');
  if (force) {
    closeDb();
    for (const suffix of ['', '-wal', '-shm']) {
      const target = `${config.dbPath}${suffix}`;
      if (fs.existsSync(target)) {
        fs.unlinkSync(target);
      }
    }
  }
  const db = getDb();
  const result = seedDatabase(db, { force });
  console.log(result.message);
}

module.exports = {
  seedDatabase,
};
