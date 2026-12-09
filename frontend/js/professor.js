/**
 * Professor Module Controller
 * Handles dashboard, assigned subjects, sessions list, attendance roster,
 * manual attendance correction workflow, and professor reports.
 */
window.AttendXProfessor = (function () {
  const {
    escapeHtml,
    formatDateTime,
    formatTimeOnly,
    getQueryParam,
    showAlert,
    hideAlert,
    renderAttendanceBadge,
    renderMethodLabel,
    refreshIcons,
  } = window.AttendXUtils;

  async function startAttendanceForSubject(subjectId, notes, alertEl) {
    try {
      const res = await window.AttendXApi.post('/api/professor/sessions', { subjectId, notes });
      window.location.href = `/professor/live-session.html?sessionId=${encodeURIComponent(res.session.session_id)}`;
    } catch (err) {
      if (err.code === 'ACTIVE_SESSION_EXISTS' && err.data && err.data.session_id) {
        window.location.href = `/professor/live-session.html?sessionId=${encodeURIComponent(err.data.session_id)}`;
        return;
      }
      showAlert(alertEl, 'danger', err.message);
    }
  }

  async function initDashboard() {
    const user = await window.AttendXAuth.requirePageAuth('PROFESSOR');
    if (!user) return;
    window.AttendXUtils.initSidebarToggle();

    const alertEl = document.getElementById('page-alert');

    try {
      const data = await window.AttendXApi.get('/api/professor/dashboard');
      const { profile, stats, activeSession, subjects, recentSessions } = data;

      document.getElementById('prof-greeting').textContent = `Welcome, ${profile.name}`;
      document.getElementById('prof-meta').textContent =
        `${profile.department} Department • Employee Code: ${profile.employee_code || 'N/A'}`;
      document.getElementById('stat-subjects').textContent = stats.assignedSubjects;
      document.getElementById('stat-sessions').textContent = stats.totalSessions;

      const activeBanner = document.getElementById('active-session-banner');
      if (activeSession) {
        activeBanner.classList.remove('hidden');
        document.getElementById('active-session-text').textContent =
          `${activeSession.subject_code} – ${activeSession.subject_name} (Session #${activeSession.session_id} • ${activeSession.present_count}/${activeSession.enrolled_count} present)`;
        document.getElementById('active-session-link').href =
          `/professor/live-session.html?sessionId=${encodeURIComponent(activeSession.session_id)}`;
      }

      // Quick start subject dropdown
      const quickSelect = document.getElementById('quick-subject-select');
      subjects.forEach((sub) => {
        const opt = document.createElement('option');
        opt.value = sub.subject_id;
        opt.textContent = `${sub.subject_code} – ${sub.subject_name} (Sem ${sub.semester} Sec ${sub.section})`;
        quickSelect.appendChild(opt);
      });

      const quickForm = document.getElementById('quick-start-form');
      quickForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!quickSelect.value) {
          showAlert(alertEl, 'warning', 'Please select a subject first.');
          return;
        }
        const notes = document.getElementById('quick-session-notes').value;
        await startAttendanceForSubject(quickSelect.value, notes, alertEl);
      });

      // Assigned subjects cards
      const subjectsGrid = document.getElementById('prof-subjects-grid');
      if (subjects.length === 0) {
        subjectsGrid.innerHTML = '<div class="card empty-state">No subjects assigned to your account yet.</div>';
      } else {
        subjectsGrid.innerHTML = subjects
          .map(
            (sub) => `
          <div class="card" style="display:flex; flex-direction:column; gap:10px;">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
              <div>
                <span class="subject-code-tag">${escapeHtml(sub.subject_code)}</span>
                <h3>${escapeHtml(sub.subject_name)}</h3>
                <p class="small muted">Sem ${escapeHtml(sub.semester)} • Sec ${escapeHtml(sub.section)} • ${sub.enrolled_count} students</p>
              </div>
              ${sub.active_session_id ? '<span class="badge badge-success">Active Now</span>' : ''}
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:auto;">
              ${
                sub.active_session_id
                  ? `<a href="/professor/live-session.html?sessionId=${encodeURIComponent(sub.active_session_id)}" class="btn btn-primary btn-sm">Open Live QR</a>`
                  : `<button type="button" class="btn btn-primary btn-sm" data-start-subject="${escapeHtml(sub.subject_id)}">Start Attendance</button>`
              }
              <a href="/professor/sessions.html?subjectId=${encodeURIComponent(sub.subject_id)}" class="btn btn-secondary btn-sm">Sessions (${sub.total_sessions})</a>
            </div>
          </div>
        `
          )
          .join('');

        subjectsGrid.querySelectorAll('[data-start-subject]').forEach((btn) => {
          btn.addEventListener('click', () => {
            startAttendanceForSubject(btn.dataset.startSubject, '', alertEl);
          });
        });
      }

      // Recent sessions table
      const tbody = document.getElementById('recent-sessions-body');
      if (recentSessions.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="empty-state">No sessions started yet.</td></tr>';
      } else {
        tbody.innerHTML = recentSessions
          .map(
            (s) => `
          <tr>
            <td>#${escapeHtml(s.session_id)}</td>
            <td><strong>${escapeHtml(s.subject_code)}</strong><br><span class="small muted">${escapeHtml(s.subject_name)}</span></td>
            <td>${escapeHtml(formatDateTime(s.started_at))}</td>
            <td><span class="badge ${s.status === 'ACTIVE' ? 'badge-success' : 'badge-neutral'}">${escapeHtml(s.status)}</span></td>
            <td>${s.present_count} / ${s.enrolled_count}</td>
            <td>
              <div class="action-group">
                ${
                  s.status === 'ACTIVE'
                    ? `<a href="/professor/live-session.html?sessionId=${encodeURIComponent(s.session_id)}" class="btn btn-primary btn-sm">Live QR</a>`
                    : ''
                }
                <a href="/professor/roster.html?sessionId=${encodeURIComponent(s.session_id)}" class="btn btn-secondary btn-sm">Roster</a>
              </div>
            </td>
          </tr>
        `
          )
          .join('');
      }

      refreshIcons();
    } catch (err) {
      showAlert(alertEl, 'danger', err.message);
    }
  }

  async function initSubjectsPage() {
    const user = await window.AttendXAuth.requirePageAuth('PROFESSOR');
    if (!user) return;
    window.AttendXUtils.initSidebarToggle();

    const alertEl = document.getElementById('page-alert');
    const listEl = document.getElementById('subjects-list');
    const detailCard = document.getElementById('subject-detail-card');

    try {
      const data = await window.AttendXApi.get('/api/professor/subjects');
      const subjects = data.subjects || [];

      if (subjects.length === 0) {
        listEl.innerHTML = '<div class="card empty-state">No assigned subjects found.</div>';
        return;
      }

      listEl.innerHTML = subjects
        .map(
          (sub) => `
        <div class="card" style="display:flex; flex-direction:column; gap:10px;">
          <div style="display:flex; justify-content:space-between; gap:8px; align-items:flex-start;">
            <div>
              <span class="subject-code-tag">${escapeHtml(sub.subject_code)}</span>
              <h3>${escapeHtml(sub.subject_name)}</h3>
              <p class="small muted">Sem ${escapeHtml(sub.semester)} • Sec ${escapeHtml(sub.section)}</p>
            </div>
            ${sub.active_session_id ? '<span class="badge badge-success">Session Active</span>' : ''}
          </div>
          <p class="small muted">Enrolled: <strong>${sub.enrolled_count}</strong> • Conducted Sessions: <strong>${sub.conducted_sessions}</strong></p>
          <div class="action-group">
            ${
              sub.active_session_id
                ? `<a href="/professor/live-session.html?sessionId=${encodeURIComponent(sub.active_session_id)}" class="btn btn-primary btn-sm">Open Live QR</a>`
                : `<button type="button" class="btn btn-primary btn-sm" data-start-id="${escapeHtml(sub.subject_id)}">Start Session</button>`
            }
            <button type="button" class="btn btn-secondary btn-sm" data-view-id="${escapeHtml(sub.subject_id)}">View Enrolled & Sessions</button>
          </div>
        </div>
      `
        )
        .join('');

      listEl.querySelectorAll('[data-start-id]').forEach((btn) => {
        btn.addEventListener('click', () => startAttendanceForSubject(btn.dataset.startId, '', alertEl));
      });

      listEl.querySelectorAll('[data-view-id]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          hideAlert(alertEl);
          try {
            const detail = await window.AttendXApi.get(
              `/api/professor/subjects/${encodeURIComponent(btn.dataset.viewId)}`
            );
            detailCard.classList.remove('hidden');
            document.getElementById('detail-subject-heading').textContent =
              `${detail.subject.subject_code} – ${detail.subject.subject_name}`;
            document.getElementById('detail-subject-meta').textContent =
              `Sem ${detail.subject.semester} Sec ${detail.subject.section} • ${detail.subject.enrolled_count} enrolled • ${detail.subject.conducted_sessions} conducted sessions`;

            const enrolledBody = document.getElementById('detail-enrolled-body');
            enrolledBody.innerHTML =
              detail.enrolledStudents.length === 0
                ? '<tr><td colspan="4" class="empty-state">No students enrolled.</td></tr>'
                : detail.enrolledStudents
                    .map(
                      (st) => `
                  <tr>
                    <td>${escapeHtml(st.roll_number)}</td>
                    <td>${escapeHtml(st.name)}</td>
                    <td>${st.attended} / ${st.conducted}</td>
                    <td><strong>${escapeHtml(st.percentageText)}</strong></td>
                  </tr>
                `
                    )
                    .join('');

            const sessionsBody = document.getElementById('detail-sessions-body');
            sessionsBody.innerHTML =
              detail.sessions.length === 0
                ? '<tr><td colspan="5" class="empty-state">No sessions conducted yet.</td></tr>'
                : detail.sessions
                    .map(
                      (s) => `
                  <tr>
                    <td>#${escapeHtml(s.session_id)}</td>
                    <td>${escapeHtml(formatDateTime(s.started_at))}</td>
                    <td><span class="badge ${s.status === 'ACTIVE' ? 'badge-success' : 'badge-neutral'}">${escapeHtml(s.status)}</span></td>
                    <td>${s.present_count} / ${s.enrolled_count}</td>
                    <td><a href="/professor/roster.html?sessionId=${encodeURIComponent(s.session_id)}" class="btn btn-secondary btn-sm">Open Roster</a></td>
                  </tr>
                `
                    )
                    .join('');

            detailCard.scrollIntoView({ behavior: 'smooth' });
          } catch (err) {
            showAlert(alertEl, 'danger', err.message);
          }
        });
      });

      refreshIcons();
    } catch (err) {
      showAlert(alertEl, 'danger', err.message);
    }
  }

  async function initSessionsPage() {
    const user = await window.AttendXAuth.requirePageAuth('PROFESSOR');
    if (!user) return;
    window.AttendXUtils.initSidebarToggle();

    const alertEl = document.getElementById('page-alert');
    const filterSelect = document.getElementById('filter-subject');
    const newSubjectSelect = document.getElementById('new-session-subject');
    const newForm = document.getElementById('new-session-form');
    const tbody = document.getElementById('sessions-table-body');

    const initialSubjectId = getQueryParam('subjectId') || '';

    try {
      const subData = await window.AttendXApi.get('/api/professor/subjects');
      (subData.subjects || []).forEach((sub) => {
        const opt1 = document.createElement('option');
        opt1.value = sub.subject_id;
        opt1.textContent = `${sub.subject_code} – ${sub.subject_name}`;
        filterSelect.appendChild(opt1);

        const opt2 = document.createElement('option');
        opt2.value = sub.subject_id;
        opt2.textContent = `${sub.subject_code} – ${sub.subject_name} (Sec ${sub.section})`;
        newSubjectSelect.appendChild(opt2);
      });

      if (initialSubjectId) {
        filterSelect.value = initialSubjectId;
      }
    } catch (err) {
      showAlert(alertEl, 'danger', err.message);
    }

    async function loadSessions() {
      const params = new URLSearchParams();
      if (filterSelect.value) params.set('subjectId', filterSelect.value);
      try {
        const data = await window.AttendXApi.get(`/api/professor/sessions?${params.toString()}`);
        const sessions = data.sessions || [];
        if (sessions.length === 0) {
          tbody.innerHTML = '<tr><td colspan="6" class="empty-state">No sessions found.</td></tr>';
        } else {
          tbody.innerHTML = sessions
            .map(
              (s) => `
            <tr>
              <td>#${escapeHtml(s.session_id)}</td>
              <td><strong>${escapeHtml(s.subject_code)}</strong><br><span class="small muted">${escapeHtml(s.subject_name)}</span></td>
              <td>${escapeHtml(formatDateTime(s.started_at))}</td>
              <td><span class="badge ${s.status === 'ACTIVE' ? 'badge-success' : 'badge-neutral'}">${escapeHtml(s.status)}</span></td>
              <td>${s.present_count} / ${s.enrolled_count}</td>
              <td>
                <div class="action-group">
                  ${
                    s.status === 'ACTIVE'
                      ? `<a href="/professor/live-session.html?sessionId=${encodeURIComponent(s.session_id)}" class="btn btn-primary btn-sm">Live QR</a>`
                      : ''
                  }
                  <a href="/professor/roster.html?sessionId=${encodeURIComponent(s.session_id)}" class="btn btn-secondary btn-sm">Roster & Correction</a>
                </div>
              </td>
            </tr>
          `
            )
            .join('');
        }
      } catch (err) {
        showAlert(alertEl, 'danger', err.message);
      }
    }

    filterSelect.addEventListener('change', loadSessions);

    newForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!newSubjectSelect.value) {
        showAlert(alertEl, 'warning', 'Please select a subject to start a session.');
        return;
      }
      const notes = document.getElementById('new-session-notes').value;
      await startAttendanceForSubject(newSubjectSelect.value, notes, alertEl);
    });

    await loadSessions();
    refreshIcons();
  }

  async function initRosterPage() {
    const user = await window.AttendXAuth.requirePageAuth('PROFESSOR');
    if (!user) return;
    window.AttendXUtils.initSidebarToggle();

    const alertEl = document.getElementById('page-alert');
    const sessionSelect = document.getElementById('session-select');
    const searchInput = document.getElementById('roster-search');
    const tbody = document.getElementById('roster-table-body');
    const metaBox = document.getElementById('roster-session-meta');

    // Manual correction modal elements
    const modal = document.getElementById('correction-modal');
    const modalMeta = document.getElementById('correction-modal-meta');
    const modalReason = document.getElementById('correction-reason');
    const modalAlert = document.getElementById('correction-modal-alert');
    const modalForm = document.getElementById('correction-form');
    const modalCancel = document.getElementById('correction-cancel-btn');
    const modalSubmit = document.getElementById('correction-submit-btn');

    let selectedStudentForCorrection = null;
    let currentSessionId = getQueryParam('sessionId') || '';

    async function loadRoster() {
      if (!currentSessionId) {
        tbody.innerHTML =
          '<tr><td colspan="6" class="empty-state">Select a session above to view the attendance roster.</td></tr>';
        return;
      }

      const params = new URLSearchParams();
      if (searchInput.value.trim()) params.set('search', searchInput.value.trim());

      try {
        const data = await window.AttendXApi.get(
          `/api/professor/sessions/${encodeURIComponent(currentSessionId)}/roster?${params.toString()}`
        );
        const { session, roster } = data;

        metaBox.textContent =
          `${session.subject_code} – ${session.subject_name} • Session #${session.session_id} (${session.status}) • ${session.present_count}/${session.enrolled_count} Present`;

        if (roster.length === 0) {
          tbody.innerHTML =
            '<tr><td colspan="6" class="empty-state">No students match your search criteria.</td></tr>';
          return;
        }

        tbody.innerHTML = roster
          .map(
            (r) => `
          <tr>
            <td><strong>${escapeHtml(r.roll_number)}</strong></td>
            <td>${escapeHtml(r.name)}</td>
            <td>${renderAttendanceBadge(r.effective_status, r.method)}</td>
            <td>${escapeHtml(r.effective_status === 'PRESENT' ? formatTimeOnly(r.marked_at) : '—')}</td>
            <td>
              ${escapeHtml(renderMethodLabel(r.method, r.effective_status))}
              ${r.correction_reason ? `<div class="small muted">Reason: ${escapeHtml(r.correction_reason)}</div>` : ''}
            </td>
            <td>
              ${
                r.effective_status === 'ABSENT'
                  ? `<button type="button" class="btn btn-accent btn-sm" data-correct-student="${escapeHtml(r.student_id)}" data-student-name="${escapeHtml(r.name)}" data-student-roll="${escapeHtml(r.roll_number)}">Manual Correction</button>`
                  : '<span class="small muted">Verified</span>'
              }
            </td>
          </tr>
        `
          )
          .join('');

        tbody.querySelectorAll('[data-correct-student]').forEach((btn) => {
          btn.addEventListener('click', () => {
            selectedStudentForCorrection = {
              studentId: btn.dataset.correctStudent,
              name: btn.dataset.studentName,
              roll: btn.dataset.studentRoll,
            };
            hideAlert(modalAlert);
            modalReason.value = '';
            modalMeta.textContent =
              `Student: ${selectedStudentForCorrection.name} (${selectedStudentForCorrection.roll}) • ${session.subject_code} Session #${session.session_id}`;
            modal.classList.remove('hidden');
            modalReason.focus();
          });
        });
      } catch (err) {
        showAlert(alertEl, 'danger', err.message);
      }
    }

    try {
      const sessData = await window.AttendXApi.get('/api/professor/sessions');
      const sessions = sessData.sessions || [];
      sessions.forEach((s) => {
        const opt = document.createElement('option');
        opt.value = s.session_id;
        opt.textContent = `#${s.session_id} – ${s.subject_code} (${formatDateTime(s.started_at)}) [${s.status}]`;
        sessionSelect.appendChild(opt);
      });

      if (!currentSessionId && sessions.length > 0) {
        currentSessionId = String(sessions[0].session_id);
      }
      if (currentSessionId) {
        sessionSelect.value = currentSessionId;
      }
    } catch (err) {
      showAlert(alertEl, 'danger', err.message);
    }

    sessionSelect.addEventListener('change', () => {
      currentSessionId = sessionSelect.value;
      loadRoster();
    });

    searchInput.addEventListener('input', loadRoster);

    modalCancel.addEventListener('click', () => {
      modal.classList.add('hidden');
      selectedStudentForCorrection = null;
    });

    modalForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideAlert(modalAlert);
      if (!selectedStudentForCorrection) return;

      const reason = modalReason.value.trim();
      if (!reason) {
        showAlert(modalAlert, 'warning', 'Please enter a valid reason before submitting.');
        return;
      }

      modalSubmit.disabled = true;
      modalSubmit.textContent = 'Saving...';

      try {
        const res = await window.AttendXApi.post(
          `/api/professor/sessions/${encodeURIComponent(currentSessionId)}/manual-correction`,
          {
            studentId: selectedStudentForCorrection.studentId,
            reason,
          }
        );
        modal.classList.add('hidden');
        showAlert(alertEl, 'success', res.message);
        await loadRoster();
      } catch (err) {
        showAlert(modalAlert, 'danger', err.message);
      } finally {
        modalSubmit.disabled = false;
        modalSubmit.textContent = 'Confirm Correction';
      }
    });

    await loadRoster();
    refreshIcons();
  }

  async function initReportsPage() {
    const user = await window.AttendXAuth.requirePageAuth('PROFESSOR');
    if (!user) return;
    window.AttendXUtils.initSidebarToggle();

    const alertEl = document.getElementById('page-alert');
    const subjectFilter = document.getElementById('report-subject-filter');
    const sessionsBody = document.getElementById('report-sessions-body');
    const studentsBody = document.getElementById('report-students-body');
    const correctionsBody = document.getElementById('report-corrections-body');

    let subjectsLoaded = false;

    async function loadReports() {
      const params = new URLSearchParams();
      if (subjectFilter.value) params.set('subjectId', subjectFilter.value);

      try {
        const data = await window.AttendXApi.get(`/api/professor/reports?${params.toString()}`);

        if (!subjectsLoaded) {
          (data.subjects || []).forEach((sub) => {
            const opt = document.createElement('option');
            opt.value = sub.subject_id;
            opt.textContent = `${sub.subject_code} – ${sub.subject_name}`;
            subjectFilter.appendChild(opt);
          });
          subjectsLoaded = true;
        }

        const sessions = data.sessions || [];
        sessionsBody.innerHTML =
          sessions.length === 0
            ? '<tr><td colspan="6" class="empty-state">No finalized sessions found.</td></tr>'
            : sessions
                .map(
                  (s) => `
              <tr>
                <td>#${escapeHtml(s.session_id)}</td>
                <td><strong>${escapeHtml(s.subject_code)}</strong><br><span class="small muted">${escapeHtml(s.subject_name)}</span></td>
                <td>${escapeHtml(formatDateTime(s.started_at))}</td>
                <td><span class="badge badge-success">${s.present_count} Present</span></td>
                <td><span class="badge badge-danger">${s.absent_count} Absent</span></td>
                <td><a href="/professor/roster.html?sessionId=${encodeURIComponent(s.session_id)}" class="btn btn-secondary btn-sm">View Roster</a></td>
              </tr>
            `
                )
                .join('');

        const students = data.studentSummaries || [];
        studentsBody.innerHTML =
          students.length === 0
            ? '<tr><td colspan="5" class="empty-state">No student attendance summaries available.</td></tr>'
            : students
                .map(
                  (st) => `
              <tr>
                <td><strong>${escapeHtml(st.roll_number)}</strong></td>
                <td>${escapeHtml(st.student_name)}</td>
                <td>${escapeHtml(st.subject_code)} – ${escapeHtml(st.subject_name)}</td>
                <td>${st.attended} / ${st.conducted}</td>
                <td><strong>${escapeHtml(st.percentageText)}</strong></td>
              </tr>
            `
                )
                .join('');

        const corrections = data.corrections || [];
        correctionsBody.innerHTML =
          corrections.length === 0
            ? '<tr><td colspan="6" class="empty-state">No manual corrections recorded for your assigned subjects.</td></tr>'
            : corrections
                .map(
                  (c) => `
              <tr>
                <td>#${escapeHtml(c.session_id)} (${escapeHtml(c.subject_code)})</td>
                <td>${escapeHtml(c.student_name)}<br><span class="small muted">${escapeHtml(c.roll_number)}</span></td>
                <td><span class="badge badge-neutral">${escapeHtml(c.previous_status)}</span> → <span class="badge badge-warning">${escapeHtml(c.updated_status)}</span></td>
                <td class="audit-reason-cell">${escapeHtml(c.reason)}</td>
                <td>${escapeHtml(c.professor_name)}</td>
                <td>${escapeHtml(formatDateTime(c.corrected_at))}</td>
              </tr>
            `
                )
                .join('');
      } catch (err) {
        showAlert(alertEl, 'danger', err.message);
      }
    }

    subjectFilter.addEventListener('change', loadReports);
    await loadReports();
    refreshIcons();
  }

  return {
    initDashboard,
    initSubjectsPage,
    initSessionsPage,
    initRosterPage,
    initReportsPage,
  };
})();
