/**
 * Administrator Module Controller
 * Manages dashboard, students, professors, subjects, assignments,
 * enrollments, read-only correction audit inspection, and exceptional dispute reviews.
 */
window.AttendXAdmin = (function () {
  const { escapeHtml, formatDateTime, getQueryParam, showAlert, hideAlert, refreshIcons } =
    window.AttendXUtils;

  function renderDecisionBadge(decision) {
    if (decision === 'ACCEPTED') return '<span class="badge badge-success">Accepted</span>';
    if (decision === 'REJECTED') return '<span class="badge badge-danger">Rejected</span>';
    if (decision === 'FURTHER_REVIEW_REQUIRED') {
      return '<span class="badge badge-warning">Further Review Required</span>';
    }
    return '<span class="badge badge-neutral">Unreviewed</span>';
  }

  async function initDashboard() {
    const user = await window.AttendXAuth.requirePageAuth('ADMIN');
    if (!user) return;
    window.AttendXUtils.initSidebarToggle();

    const alertEl = document.getElementById('page-alert');
    try {
      const data = await window.AttendXApi.get('/api/admin/dashboard');
      const { counts, recentSessions, recentCorrections } = data;

      document.getElementById('stat-students').textContent = counts.totalStudents;
      document.getElementById('stat-professors').textContent = counts.totalProfessors;
      document.getElementById('stat-subjects').textContent = counts.totalSubjects;
      document.getElementById('stat-sessions').textContent = counts.totalSessions;
      document.getElementById('stat-corrections').textContent = counts.totalCorrections;

      const sessBody = document.getElementById('admin-recent-sessions');
      sessBody.innerHTML =
        recentSessions.length === 0
          ? '<tr><td colspan="5" class="empty-state">No attendance sessions recorded yet.</td></tr>'
          : recentSessions
              .map(
                (s) => `
            <tr>
              <td>#${escapeHtml(s.session_id)}</td>
              <td><strong>${escapeHtml(s.subject_code)}</strong> – ${escapeHtml(s.subject_name)}</td>
              <td>${escapeHtml(s.professor_name)}</td>
              <td>${escapeHtml(formatDateTime(s.started_at))}</td>
              <td><span class="badge ${s.status === 'ACTIVE' ? 'badge-success' : 'badge-neutral'}">${escapeHtml(s.status)}</span> (${s.present_count})</td>
            </tr>
          `
              )
              .join('');

      const corrBody = document.getElementById('admin-recent-corrections');
      corrBody.innerHTML =
        recentCorrections.length === 0
          ? '<tr><td colspan="5" class="empty-state">No manual corrections recorded yet.</td></tr>'
          : recentCorrections
              .map(
                (c) => `
            <tr>
              <td>${escapeHtml(c.student_name)}<br><span class="small muted">${escapeHtml(c.roll_number)}</span></td>
              <td>${escapeHtml(c.subject_code)} (Session #${escapeHtml(c.session_id)})</td>
              <td>${escapeHtml(c.professor_name)}</td>
              <td class="audit-reason-cell">${escapeHtml(c.reason)}</td>
              <td>${renderDecisionBadge(c.latest_decision)}</td>
            </tr>
          `
              )
              .join('');

      refreshIcons();
    } catch (err) {
      showAlert(alertEl, 'danger', err.message);
    }
  }

  async function initStudentsPage() {
    const user = await window.AttendXAuth.requirePageAuth('ADMIN');
    if (!user) return;
    window.AttendXUtils.initSidebarToggle();

    const alertEl = document.getElementById('page-alert');
    const tbody = document.getElementById('students-table-body');
    const createForm = document.getElementById('create-student-form');

    const editModal = document.getElementById('edit-student-modal');
    const editForm = document.getElementById('edit-student-form');
    const editAlert = document.getElementById('edit-student-alert');
    let editingStudentId = null;
    let studentCache = [];

    async function loadStudents() {
      try {
        const data = await window.AttendXApi.get('/api/admin/students');
        studentCache = data.students || [];
        if (studentCache.length === 0) {
          tbody.innerHTML = '<tr><td colspan="7" class="empty-state">No students registered.</td></tr>';
          return;
        }

        tbody.innerHTML = studentCache
          .map(
            (st) => `
          <tr>
            <td><strong>${escapeHtml(st.roll_number)}</strong></td>
            <td>${escapeHtml(st.name)}<br><span class="small muted">${escapeHtml(st.email)}</span></td>
            <td>${escapeHtml(st.department)}</td>
            <td>Sem ${escapeHtml(st.semester)} • Sec ${escapeHtml(st.section)}</td>
            <td>${st.enrolled_count}</td>
            <td><span class="badge ${st.account_status === 'ACTIVE' ? 'badge-success' : 'badge-danger'}">${escapeHtml(st.account_status)}</span></td>
            <td>
              <div class="action-group">
                <button type="button" class="btn btn-secondary btn-sm" data-edit-student="${escapeHtml(st.student_id)}">Edit</button>
                <button type="button" class="btn ${st.account_status === 'ACTIVE' ? 'btn-danger' : 'btn-primary'} btn-sm" data-toggle-user="${escapeHtml(st.user_id)}" data-next-status="${st.account_status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE'}">
                  ${st.account_status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                </button>
              </div>
            </td>
          </tr>
        `
          )
          .join('');

        tbody.querySelectorAll('[data-edit-student]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const st = studentCache.find((item) => String(item.student_id) === btn.dataset.editStudent);
            if (!st) return;
            editingStudentId = st.student_id;
            hideAlert(editAlert);
            document.getElementById('edit-st-name').value = st.name;
            document.getElementById('edit-st-roll').value = st.roll_number;
            document.getElementById('edit-st-dept').value = st.department;
            document.getElementById('edit-st-sem').value = st.semester;
            document.getElementById('edit-st-sec').value = st.section;
            document.getElementById('edit-st-status').value = st.account_status;
            editModal.classList.remove('hidden');
          });
        });

        tbody.querySelectorAll('[data-toggle-user]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            try {
              const res = await window.AttendXApi.patch(
                `/api/admin/users/${encodeURIComponent(btn.dataset.toggleUser)}/status`,
                { accountStatus: btn.dataset.nextStatus }
              );
              showAlert(alertEl, 'success', res.message);
              await loadStudents();
            } catch (err) {
              showAlert(alertEl, 'danger', err.message);
            }
          });
        });
      } catch (err) {
        showAlert(alertEl, 'danger', err.message);
      }
    }

    createForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideAlert(alertEl);
      const payload = {
        name: document.getElementById('st-name').value,
        email: document.getElementById('st-email').value,
        password: document.getElementById('st-password').value,
        rollNumber: document.getElementById('st-roll').value,
        department: document.getElementById('st-dept').value,
        semester: document.getElementById('st-sem').value,
        section: document.getElementById('st-sec').value,
      };

      try {
        const res = await window.AttendXApi.post('/api/admin/students', payload);
        createForm.reset();
        document.getElementById('st-dept').value = 'CSE';
        showAlert(alertEl, 'success', res.message);
        await loadStudents();
      } catch (err) {
        showAlert(alertEl, 'danger', err.message);
      }
    });

    document.getElementById('edit-st-cancel').addEventListener('click', () => {
      editModal.classList.add('hidden');
    });

    editForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideAlert(editAlert);
      try {
        const res = await window.AttendXApi.put(
          `/api/admin/students/${encodeURIComponent(editingStudentId)}`,
          {
            name: document.getElementById('edit-st-name').value,
            rollNumber: document.getElementById('edit-st-roll').value,
            department: document.getElementById('edit-st-dept').value,
            semester: document.getElementById('edit-st-sem').value,
            section: document.getElementById('edit-st-sec').value,
            accountStatus: document.getElementById('edit-st-status').value,
          }
        );
        editModal.classList.add('hidden');
        showAlert(alertEl, 'success', res.message);
        await loadStudents();
      } catch (err) {
        showAlert(editAlert, 'danger', err.message);
      }
    });

    await loadStudents();
    refreshIcons();
  }

  async function initProfessorsPage() {
    const user = await window.AttendXAuth.requirePageAuth('ADMIN');
    if (!user) return;
    window.AttendXUtils.initSidebarToggle();

    const alertEl = document.getElementById('page-alert');
    const tbody = document.getElementById('professors-table-body');
    const createForm = document.getElementById('create-prof-form');

    const editModal = document.getElementById('edit-prof-modal');
    const editForm = document.getElementById('edit-prof-form');
    const editAlert = document.getElementById('edit-prof-alert');
    let editingProfId = null;
    let profCache = [];

    async function loadProfessors() {
      try {
        const data = await window.AttendXApi.get('/api/admin/professors');
        profCache = data.professors || [];
        if (profCache.length === 0) {
          tbody.innerHTML = '<tr><td colspan="6" class="empty-state">No professors registered.</td></tr>';
          return;
        }

        tbody.innerHTML = profCache
          .map(
            (p) => `
          <tr>
            <td><strong>${escapeHtml(p.employee_code || '—')}</strong></td>
            <td>${escapeHtml(p.name)}<br><span class="small muted">${escapeHtml(p.email)}</span></td>
            <td>${escapeHtml(p.department)}</td>
            <td>${p.assigned_count}</td>
            <td><span class="badge ${p.account_status === 'ACTIVE' ? 'badge-success' : 'badge-danger'}">${escapeHtml(p.account_status)}</span></td>
            <td>
              <div class="action-group">
                <button type="button" class="btn btn-secondary btn-sm" data-edit-prof="${escapeHtml(p.professor_id)}">Edit</button>
                <button type="button" class="btn ${p.account_status === 'ACTIVE' ? 'btn-danger' : 'btn-primary'} btn-sm" data-toggle-user="${escapeHtml(p.user_id)}" data-next-status="${p.account_status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE'}">
                  ${p.account_status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                </button>
              </div>
            </td>
          </tr>
        `
          )
          .join('');

        tbody.querySelectorAll('[data-edit-prof]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const p = profCache.find((item) => String(item.professor_id) === btn.dataset.editProf);
            if (!p) return;
            editingProfId = p.professor_id;
            hideAlert(editAlert);
            document.getElementById('edit-prof-name').value = p.name;
            document.getElementById('edit-prof-code').value = p.employee_code || '';
            document.getElementById('edit-prof-dept').value = p.department;
            document.getElementById('edit-prof-status').value = p.account_status;
            editModal.classList.remove('hidden');
          });
        });

        tbody.querySelectorAll('[data-toggle-user]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            try {
              const res = await window.AttendXApi.patch(
                `/api/admin/users/${encodeURIComponent(btn.dataset.toggleUser)}/status`,
                { accountStatus: btn.dataset.nextStatus }
              );
              showAlert(alertEl, 'success', res.message);
              await loadProfessors();
            } catch (err) {
              showAlert(alertEl, 'danger', err.message);
            }
          });
        });
      } catch (err) {
        showAlert(alertEl, 'danger', err.message);
      }
    }

    createForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideAlert(alertEl);
      try {
        const res = await window.AttendXApi.post('/api/admin/professors', {
          name: document.getElementById('prof-name').value,
          email: document.getElementById('prof-email').value,
          password: document.getElementById('prof-password').value,
          employeeCode: document.getElementById('prof-code').value,
          department: document.getElementById('prof-dept').value,
        });
        createForm.reset();
        document.getElementById('prof-dept').value = 'CSE';
        showAlert(alertEl, 'success', res.message);
        await loadProfessors();
      } catch (err) {
        showAlert(alertEl, 'danger', err.message);
      }
    });

    document.getElementById('edit-prof-cancel').addEventListener('click', () => {
      editModal.classList.add('hidden');
    });

    editForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideAlert(editAlert);
      try {
        const res = await window.AttendXApi.put(
          `/api/admin/professors/${encodeURIComponent(editingProfId)}`,
          {
            name: document.getElementById('edit-prof-name').value,
            employeeCode: document.getElementById('edit-prof-code').value,
            department: document.getElementById('edit-prof-dept').value,
            accountStatus: document.getElementById('edit-prof-status').value,
          }
        );
        editModal.classList.add('hidden');
        showAlert(alertEl, 'success', res.message);
        await loadProfessors();
      } catch (err) {
        showAlert(editAlert, 'danger', err.message);
      }
    });

    await loadProfessors();
    refreshIcons();
  }

  async function initSubjectsPage() {
    const user = await window.AttendXAuth.requirePageAuth('ADMIN');
    if (!user) return;
    window.AttendXUtils.initSidebarToggle();

    const alertEl = document.getElementById('page-alert');
    const tbody = document.getElementById('subjects-table-body');
    const createForm = document.getElementById('create-subject-form');

    const editModal = document.getElementById('edit-subject-modal');
    const editForm = document.getElementById('edit-subject-form');
    const editAlert = document.getElementById('edit-subject-alert');
    let editingSubjectId = null;
    let subjectCache = [];

    async function loadSubjects() {
      try {
        const data = await window.AttendXApi.get('/api/admin/subjects');
        subjectCache = data.subjects || [];
        if (subjectCache.length === 0) {
          tbody.innerHTML = '<tr><td colspan="7" class="empty-state">No subjects created yet.</td></tr>';
          return;
        }

        tbody.innerHTML = subjectCache
          .map(
            (sub) => `
          <tr>
            <td><strong>${escapeHtml(sub.subject_code)}</strong></td>
            <td>${escapeHtml(sub.subject_name)}</td>
            <td>${escapeHtml(sub.department)} • Sem ${escapeHtml(sub.semester)} Sec ${escapeHtml(sub.section)}</td>
            <td>${escapeHtml(sub.assigned_professors || 'Unassigned')}</td>
            <td>${sub.enrolled_count}</td>
            <td>${sub.session_count}</td>
            <td>
              <button type="button" class="btn btn-secondary btn-sm" data-edit-subject="${escapeHtml(sub.subject_id)}">Edit</button>
            </td>
          </tr>
        `
          )
          .join('');

        tbody.querySelectorAll('[data-edit-subject]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const sub = subjectCache.find((item) => String(item.subject_id) === btn.dataset.editSubject);
            if (!sub) return;
            editingSubjectId = sub.subject_id;
            hideAlert(editAlert);
            document.getElementById('edit-sub-code').value = sub.subject_code;
            document.getElementById('edit-sub-name').value = sub.subject_name;
            document.getElementById('edit-sub-dept').value = sub.department;
            document.getElementById('edit-sub-sem').value = sub.semester;
            document.getElementById('edit-sub-sec').value = sub.section;
            editModal.classList.remove('hidden');
          });
        });
      } catch (err) {
        showAlert(alertEl, 'danger', err.message);
      }
    }

    createForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideAlert(alertEl);
      try {
        const res = await window.AttendXApi.post('/api/admin/subjects', {
          subjectCode: document.getElementById('sub-code').value,
          subjectName: document.getElementById('sub-name').value,
          department: document.getElementById('sub-dept').value,
          semester: document.getElementById('sub-sem').value,
          section: document.getElementById('sub-sec').value,
        });
        createForm.reset();
        document.getElementById('sub-dept').value = 'CSE';
        showAlert(alertEl, 'success', res.message);
        await loadSubjects();
      } catch (err) {
        showAlert(alertEl, 'danger', err.message);
      }
    });

    document.getElementById('edit-sub-cancel').addEventListener('click', () => {
      editModal.classList.add('hidden');
    });

    editForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideAlert(editAlert);
      try {
        const res = await window.AttendXApi.put(
          `/api/admin/subjects/${encodeURIComponent(editingSubjectId)}`,
          {
            subjectCode: document.getElementById('edit-sub-code').value,
            subjectName: document.getElementById('edit-sub-name').value,
            department: document.getElementById('edit-sub-dept').value,
            semester: document.getElementById('edit-sub-sem').value,
            section: document.getElementById('edit-sub-sec').value,
          }
        );
        editModal.classList.add('hidden');
        showAlert(alertEl, 'success', res.message);
        await loadSubjects();
      } catch (err) {
        showAlert(editAlert, 'danger', err.message);
      }
    });

    await loadSubjects();
    refreshIcons();
  }

  async function initAssignmentsPage() {
    const user = await window.AttendXAuth.requirePageAuth('ADMIN');
    if (!user) return;
    window.AttendXUtils.initSidebarToggle();

    const alertEl = document.getElementById('page-alert');
    const profSelect = document.getElementById('assign-prof');
    const subSelect = document.getElementById('assign-subject');
    const secInput = document.getElementById('assign-section');
    const form = document.getElementById('create-assignment-form');
    const tbody = document.getElementById('assignments-table-body');

    async function loadData() {
      try {
        const [profData, subData, assignData] = await Promise.all([
          window.AttendXApi.get('/api/admin/professors'),
          window.AttendXApi.get('/api/admin/subjects'),
          window.AttendXApi.get('/api/admin/assignments'),
        ]);

        profSelect.innerHTML = '<option value="">Select professor...</option>';
        (profData.professors || []).forEach((p) => {
          const opt = document.createElement('option');
          opt.value = p.professor_id;
          opt.textContent = `${p.name} (${p.employee_code || p.department})`;
          profSelect.appendChild(opt);
        });

        subSelect.innerHTML = '<option value="">Select subject...</option>';
        (subData.subjects || []).forEach((s) => {
          const opt = document.createElement('option');
          opt.value = s.subject_id;
          opt.textContent = `${s.subject_code} – ${s.subject_name} (Sem ${s.semester} Sec ${s.section})`;
          subSelect.appendChild(opt);
        });

        const assignments = assignData.assignments || [];
        tbody.innerHTML =
          assignments.length === 0
            ? '<tr><td colspan="5" class="empty-state">No teaching assignments found.</td></tr>'
            : assignments
                .map(
                  (a) => `
              <tr>
                <td><strong>${escapeHtml(a.subject_code)}</strong> – ${escapeHtml(a.subject_name)}</td>
                <td>${escapeHtml(a.professor_name)}<br><span class="small muted">${escapeHtml(a.employee_code || '')}</span></td>
                <td>Sec ${escapeHtml(a.section)}</td>
                <td>${escapeHtml(formatDateTime(a.created_at))}</td>
                <td>
                  <button type="button" class="btn btn-danger btn-sm" data-remove-assign="${escapeHtml(a.assignment_id)}">Remove</button>
                </td>
              </tr>
            `
                )
                .join('');

        tbody.querySelectorAll('[data-remove-assign]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            try {
              const res = await window.AttendXApi.delete(
                `/api/admin/assignments/${encodeURIComponent(btn.dataset.removeAssign)}`
              );
              showAlert(alertEl, 'success', res.message);
              await loadData();
            } catch (err) {
              showAlert(alertEl, 'danger', err.message);
            }
          });
        });
      } catch (err) {
        showAlert(alertEl, 'danger', err.message);
      }
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideAlert(alertEl);
      try {
        const res = await window.AttendXApi.post('/api/admin/assignments', {
          professorId: profSelect.value,
          subjectId: subSelect.value,
          section: secInput.value || 'A',
        });
        showAlert(alertEl, 'success', res.message);
        await loadData();
      } catch (err) {
        showAlert(alertEl, 'danger', err.message);
      }
    });

    await loadData();
    refreshIcons();
  }

  async function initEnrollmentsPage() {
    const user = await window.AttendXAuth.requirePageAuth('ADMIN');
    if (!user) return;
    window.AttendXUtils.initSidebarToggle();

    const alertEl = document.getElementById('page-alert');
    const stSelect = document.getElementById('enroll-student');
    const subSelect = document.getElementById('enroll-subject');
    const yearInput = document.getElementById('enroll-year');
    const filterSub = document.getElementById('enroll-filter-subject');
    const form = document.getElementById('create-enrollment-form');
    const tbody = document.getElementById('enrollments-table-body');

    let dropdownsLoaded = false;

    async function loadEnrollments() {
      try {
        if (!dropdownsLoaded) {
          const [stData, subData] = await Promise.all([
            window.AttendXApi.get('/api/admin/students'),
            window.AttendXApi.get('/api/admin/subjects'),
          ]);

          (stData.students || []).forEach((s) => {
            const opt = document.createElement('option');
            opt.value = s.student_id;
            opt.textContent = `${s.roll_number} – ${s.name} (Sec ${s.section})`;
            stSelect.appendChild(opt);
          });

          (subData.subjects || []).forEach((sub) => {
            const opt1 = document.createElement('option');
            opt1.value = sub.subject_id;
            opt1.textContent = `${sub.subject_code} – ${sub.subject_name}`;
            subSelect.appendChild(opt1);

            const opt2 = document.createElement('option');
            opt2.value = sub.subject_id;
            opt2.textContent = `${sub.subject_code} – ${sub.subject_name}`;
            filterSub.appendChild(opt2);
          });

          dropdownsLoaded = true;
        }

        const params = new URLSearchParams();
        if (filterSub.value) params.set('subjectId', filterSub.value);

        const data = await window.AttendXApi.get(`/api/admin/enrollments?${params.toString()}`);
        const enrollments = data.enrollments || [];

        tbody.innerHTML =
          enrollments.length === 0
            ? '<tr><td colspan="5" class="empty-state">No enrollments match the current filter.</td></tr>'
            : enrollments
                .map(
                  (e) => `
              <tr>
                <td><strong>${escapeHtml(e.roll_number)}</strong> – ${escapeHtml(e.student_name)}</td>
                <td><strong>${escapeHtml(e.subject_code)}</strong> – ${escapeHtml(e.subject_name)}</td>
                <td>Sem ${escapeHtml(e.semester)} Sec ${escapeHtml(e.section)}</td>
                <td>${escapeHtml(e.academic_year)}</td>
                <td>
                  <button type="button" class="btn btn-danger btn-sm" data-remove-enroll="${escapeHtml(e.enrollment_id)}">Remove</button>
                </td>
              </tr>
            `
                )
                .join('');

        tbody.querySelectorAll('[data-remove-enroll]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            try {
              const res = await window.AttendXApi.delete(
                `/api/admin/enrollments/${encodeURIComponent(btn.dataset.removeEnroll)}`
              );
              showAlert(alertEl, 'success', res.message);
              await loadEnrollments();
            } catch (err) {
              showAlert(alertEl, 'danger', err.message);
            }
          });
        });
      } catch (err) {
        showAlert(alertEl, 'danger', err.message);
      }
    }

    filterSub.addEventListener('change', loadEnrollments);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideAlert(alertEl);
      try {
        const res = await window.AttendXApi.post('/api/admin/enrollments', {
          studentId: stSelect.value,
          subjectId: subSelect.value,
          academicYear: yearInput.value || '2026-27',
        });
        showAlert(alertEl, 'success', res.message);
        await loadEnrollments();
      } catch (err) {
        showAlert(alertEl, 'danger', err.message);
      }
    });

    await loadEnrollments();
    refreshIcons();
  }

  async function initCorrectionAuditPage() {
    const user = await window.AttendXAuth.requirePageAuth('ADMIN');
    if (!user) return;
    window.AttendXUtils.initSidebarToggle();

    const alertEl = document.getElementById('page-alert');
    const subjectFilter = document.getElementById('audit-subject-filter');
    const profFilter = document.getElementById('audit-prof-filter');
    const decisionFilter = document.getElementById('audit-decision-filter');
    const searchInput = document.getElementById('audit-search');
    const tbody = document.getElementById('audit-table-body');

    let filtersLoaded = false;

    async function loadAudit() {
      try {
        if (!filtersLoaded) {
          const [subData, profData] = await Promise.all([
            window.AttendXApi.get('/api/admin/subjects'),
            window.AttendXApi.get('/api/admin/professors'),
          ]);

          (subData.subjects || []).forEach((s) => {
            const opt = document.createElement('option');
            opt.value = s.subject_id;
            opt.textContent = `${s.subject_code} – ${s.subject_name}`;
            subjectFilter.appendChild(opt);
          });

          (profData.professors || []).forEach((p) => {
            const opt = document.createElement('option');
            opt.value = p.professor_id;
            opt.textContent = p.name;
            profFilter.appendChild(opt);
          });

          filtersLoaded = true;
        }

        const params = new URLSearchParams();
        if (subjectFilter.value) params.set('subjectId', subjectFilter.value);
        if (profFilter.value) params.set('professorId', profFilter.value);
        if (decisionFilter.value) params.set('decision', decisionFilter.value);
        if (searchInput.value.trim()) params.set('search', searchInput.value.trim());

        const data = await window.AttendXApi.get(`/api/admin/correction-audit?${params.toString()}`);
        const corrections = data.corrections || [];

        tbody.innerHTML =
          corrections.length === 0
            ? '<tr><td colspan="7" class="empty-state">No manual correction records match these filters.</td></tr>'
            : corrections
                .map(
                  (c) => `
              <tr>
                <td>#${escapeHtml(c.correction_id)}</td>
                <td><strong>${escapeHtml(c.student_name)}</strong><br><span class="small muted">${escapeHtml(c.roll_number)}</span></td>
                <td>${escapeHtml(c.professor_name)}<br><span class="small muted">${escapeHtml(c.subject_code)} • Session #${escapeHtml(c.session_id)}</span></td>
                <td><span class="badge badge-neutral">${escapeHtml(c.previous_status)}</span> → <span class="badge badge-warning">${escapeHtml(c.updated_status)}</span></td>
                <td class="audit-reason-cell">${escapeHtml(c.reason)}</td>
                <td>${escapeHtml(formatDateTime(c.corrected_at))}</td>
                <td>
                  <div style="display:flex; flex-direction:column; gap:6px; align-items:flex-start;">
                    ${renderDecisionBadge(c.latest_decision)}
                    <a href="/admin/dispute-reviews.html?correctionId=${encodeURIComponent(c.correction_id)}" class="btn btn-secondary btn-sm">Review Dispute</a>
                  </div>
                </td>
              </tr>
            `
                )
                .join('');
      } catch (err) {
        showAlert(alertEl, 'danger', err.message);
      }
    }

    subjectFilter.addEventListener('change', loadAudit);
    profFilter.addEventListener('change', loadAudit);
    decisionFilter.addEventListener('change', loadAudit);
    searchInput.addEventListener('input', loadAudit);

    await loadAudit();
    refreshIcons();
  }

  async function initDisputeReviewsPage() {
    const user = await window.AttendXAuth.requirePageAuth('ADMIN');
    if (!user) return;
    window.AttendXUtils.initSidebarToggle();

    const alertEl = document.getElementById('page-alert');
    const listBody = document.getElementById('disputes-table-body');
    const detailCard = document.getElementById('dispute-detail-card');
    const reviewForm = document.getElementById('dispute-review-form');
    const decisionSelect = document.getElementById('review-decision');
    const noteInput = document.getElementById('review-note');
    const timelineEl = document.getElementById('review-timeline');

    let selectedCorrectionId = getQueryParam('correctionId') || '';

    async function loadCorrectionList() {
      try {
        const data = await window.AttendXApi.get('/api/admin/correction-audit');
        const corrections = data.corrections || [];

        listBody.innerHTML =
          corrections.length === 0
            ? '<tr><td colspan="6" class="empty-state">No correction records available for review.</td></tr>'
            : corrections
                .map(
                  (c) => `
              <tr>
                <td>#${escapeHtml(c.correction_id)}</td>
                <td>${escapeHtml(c.student_name)} (${escapeHtml(c.roll_number)})</td>
                <td>${escapeHtml(c.subject_code)} • Session #${escapeHtml(c.session_id)}</td>
                <td>${escapeHtml(c.professor_name)}</td>
                <td>${renderDecisionBadge(c.latest_decision)}</td>
                <td>
                  <button type="button" class="btn btn-primary btn-sm" data-open-dispute="${escapeHtml(c.correction_id)}">Inspect & Review</button>
                </td>
              </tr>
            `
                )
                .join('');

        listBody.querySelectorAll('[data-open-dispute]').forEach((btn) => {
          btn.addEventListener('click', () => loadDisputeDetail(btn.dataset.openDispute));
        });

        if (!selectedCorrectionId && corrections.length > 0) {
          selectedCorrectionId = String(corrections[0].correction_id);
        }
        if (selectedCorrectionId) {
          await loadDisputeDetail(selectedCorrectionId);
        }
      } catch (err) {
        showAlert(alertEl, 'danger', err.message);
      }
    }

    async function loadDisputeDetail(correctionId) {
      selectedCorrectionId = String(correctionId);
      hideAlert(alertEl);
      try {
        const data = await window.AttendXApi.get(
          `/api/admin/disputes/${encodeURIComponent(correctionId)}`
        );
        const { correction, reviews } = data;

        detailCard.classList.remove('hidden');
        document.getElementById('dispute-heading').textContent =
          `Correction #${correction.correction_id} — ${correction.subject_code} (${correction.subject_name})`;
        document.getElementById('dispute-student').textContent =
          `${correction.student_name} (${correction.roll_number})`;
        document.getElementById('dispute-prof').textContent = correction.professor_name;
        document.getElementById('dispute-session').textContent =
          `Session #${correction.session_id} (${formatDateTime(correction.session_started_at)})`;
        document.getElementById('dispute-transition').textContent =
          `${correction.previous_status} → ${correction.updated_status}`;
        document.getElementById('dispute-reason').textContent = correction.reason;
        document.getElementById('dispute-time').textContent = formatDateTime(correction.corrected_at);

        timelineEl.innerHTML =
          reviews.length === 0
            ? '<p class="muted small">No administrator reviews have been logged for this correction yet.</p>'
            : reviews
                .map(
                  (r) => `
              <div class="review-entry">
                <div class="review-entry-top">
                  ${renderDecisionBadge(r.decision)}
                  <span class="small muted">${escapeHtml(r.admin_name)} • ${escapeHtml(formatDateTime(r.reviewed_at))}</span>
                </div>
                <p style="margin:0; font-size:0.9rem;">${escapeHtml(r.review_note)}</p>
              </div>
            `
                )
                .join('');
      } catch (err) {
        showAlert(alertEl, 'danger', err.message);
      }
    }

    reviewForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideAlert(alertEl);
      if (!selectedCorrectionId) return;

      const decision = decisionSelect.value;
      const reviewNote = noteInput.value.trim();
      if (!reviewNote) {
        showAlert(alertEl, 'warning', 'Please enter a review note explaining your decision.');
        return;
      }

      try {
        const res = await window.AttendXApi.post(
          `/api/admin/disputes/${encodeURIComponent(selectedCorrectionId)}/review`,
          { decision, reviewNote }
        );
        noteInput.value = '';
        showAlert(alertEl, 'success', res.message);
        await loadCorrectionList();
      } catch (err) {
        showAlert(alertEl, 'danger', err.message);
      }
    });

    await loadCorrectionList();
    refreshIcons();
  }

  return {
    initDashboard,
    initStudentsPage,
    initProfessorsPage,
    initSubjectsPage,
    initAssignmentsPage,
    initEnrollmentsPage,
    initCorrectionAuditPage,
    initDisputeReviewsPage,
  };
})();
