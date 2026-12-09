/**
 * Student Module Controller
 * Handles dashboard, subject-wise attendance, 75% calculator, subject details, history, and profile.
 */
window.AttendXStudent = (function () {
  const {
    escapeHtml,
    formatDateTime,
    formatDateOnly,
    formatTimeOnly,
    getQueryParam,
    showAlert,
    renderAttendanceBadge,
    renderMethodLabel,
    renderProgressBar,
    compute75Simulator,
    refreshIcons,
  } = window.AttendXUtils;

  function renderSubjectCard(sub) {
    const pctText = escapeHtml(sub.percentageText);
    const badgeClass =
      sub.status === 'ELIGIBLE'
        ? 'badge-success'
        : sub.status === 'WARNING'
        ? 'badge-warning'
        : sub.status === 'CRITICAL'
        ? 'badge-danger'
        : 'badge-neutral';

    return `
      <article class="subject-card">
        <div class="subject-card-top">
          <div>
            <span class="subject-code-tag">${escapeHtml(sub.subject_code)}</span>
            <h3>${escapeHtml(sub.subject_name)}</h3>
            <p class="muted small">Prof: ${escapeHtml(sub.professor_name)} • Sem ${escapeHtml(sub.semester)} Sec ${escapeHtml(sub.section)}</p>
          </div>
          <span class="badge ${badgeClass}">${escapeHtml(sub.statusLabel)}</span>
        </div>

        <div style="display:flex; justify-content:space-between; align-items:baseline;">
          <span class="small muted">${sub.attended} / ${sub.conducted} classes attended</span>
          <strong style="font-size:1.15rem;">${pctText}</strong>
        </div>

        ${renderProgressBar(sub.percentage)}

        <div class="calc-box">
          ${escapeHtml(sub.explanation)}
        </div>

        <div style="display:flex; justify-content:flex-end;">
          <a href="/student/subject-details.html?subjectId=${encodeURIComponent(sub.subject_id)}" class="btn btn-secondary btn-sm">
            View Subject Details
          </a>
        </div>
      </article>
    `;
  }

  async function initDashboard() {
    const user = await window.AttendXAuth.requirePageAuth('STUDENT');
    if (!user) return;

    const alertEl = document.getElementById('page-alert');
    try {
      const data = await window.AttendXApi.get('/api/student/dashboard');
      const { profile, overall, subjects, recentActivity } = data;

      document.getElementById('student-name').textContent = profile.name;
      document.getElementById('student-meta').textContent =
        `Roll No: ${profile.roll_number} • ${profile.department} • Sem ${profile.semester}, Sec ${profile.section}`;

      document.getElementById('overall-pct').textContent = overall.percentageText;
      document.getElementById('overall-status').textContent = overall.statusLabel;
      document.getElementById('stat-conducted').textContent = overall.conducted;
      document.getElementById('stat-attended').textContent = overall.attended;
      document.getElementById('stat-subjects').textContent = subjects.length;

      const calcBanner = document.getElementById('overall-calc-note');
      if (calcBanner) {
        calcBanner.textContent = overall.explanation;
      }

      const subjectsEl = document.getElementById('dashboard-subjects');
      if (subjects.length === 0) {
        subjectsEl.innerHTML = '<div class="card empty-state">You are not enrolled in any subjects yet.</div>';
      } else {
        subjectsEl.innerHTML = subjects.map(renderSubjectCard).join('');
      }

      const activityEl = document.getElementById('recent-activity-body');
      if (recentActivity.length === 0) {
        activityEl.innerHTML =
          '<tr><td colspan="5" class="empty-state">No finalized attendance sessions recorded yet.</td></tr>';
      } else {
        activityEl.innerHTML = recentActivity
          .map(
            (item) => `
          <tr>
            <td><strong>${escapeHtml(item.subject_code)}</strong><br><span class="small muted">${escapeHtml(item.subject_name)}</span></td>
            <td>${escapeHtml(formatDateOnly(item.started_at))}</td>
            <td>${renderAttendanceBadge(item.effective_status, item.method)}</td>
            <td>${escapeHtml(item.effective_status === 'PRESENT' ? formatTimeOnly(item.marked_at) : '—')}</td>
            <td>${escapeHtml(renderMethodLabel(item.method, item.effective_status))}</td>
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

  async function initAttendancePage() {
    const user = await window.AttendXAuth.requirePageAuth('STUDENT');
    if (!user) return;

    const alertEl = document.getElementById('page-alert');
    try {
      const data = await window.AttendXApi.get('/api/student/subjects');
      const subjects = data.subjects || [];

      const container = document.getElementById('attendance-subjects-list');
      if (subjects.length === 0) {
        container.innerHTML = '<div class="card empty-state">No enrolled subjects found.</div>';
      } else {
        container.innerHTML = subjects.map(renderSubjectCard).join('');
      }

      // Wire interactive 75% Attendance Calculator
      const simSubjectSelect = document.getElementById('sim-subject');
      const simAttended = document.getElementById('sim-attended');
      const simConducted = document.getElementById('sim-conducted');
      const simResult = document.getElementById('sim-result');

      if (simSubjectSelect) {
        subjects.forEach((sub) => {
          const opt = document.createElement('option');
          opt.value = sub.subject_id;
          opt.textContent = `${sub.subject_code} – ${sub.subject_name} (${sub.attended}/${sub.conducted})`;
          simSubjectSelect.appendChild(opt);
        });

        const updateCalcDisplay = () => {
          const calc = compute75Simulator(simAttended.value, simConducted.value);
          simResult.innerHTML = `
            <p style="margin-bottom:6px;">
              <strong>Current Percentage:</strong> ${escapeHtml(calc.percentageText)}
            </p>
            <p style="margin-bottom:0;">
              ${escapeHtml(calc.explanation)}
            </p>
          `;
        };

        simSubjectSelect.addEventListener('change', () => {
          const selected = subjects.find((s) => String(s.subject_id) === simSubjectSelect.value);
          if (selected) {
            simAttended.value = selected.attended;
            simConducted.value = selected.conducted;
          }
          updateCalcDisplay();
        });

        simAttended.addEventListener('input', updateCalcDisplay);
        simConducted.addEventListener('input', updateCalcDisplay);

        if (subjects.length > 0) {
          simSubjectSelect.value = String(subjects[0].subject_id);
          simAttended.value = subjects[0].attended;
          simConducted.value = subjects[0].conducted;
        }
        updateCalcDisplay();
      }

      refreshIcons();
    } catch (err) {
      showAlert(alertEl, 'danger', err.message);
    }
  }

  async function initSubjectDetails() {
    const user = await window.AttendXAuth.requirePageAuth('STUDENT');
    if (!user) return;

    const alertEl = document.getElementById('page-alert');
    const subjectId = getQueryParam('subjectId');
    if (!subjectId) {
      showAlert(alertEl, 'warning', 'No subject selected.');
      return;
    }

    try {
      const data = await window.AttendXApi.get(`/api/student/subjects/${encodeURIComponent(subjectId)}`);
      const { subject, sessions } = data;

      document.getElementById('subject-title').textContent = `${subject.subject_code} – ${subject.subject_name}`;
      document.getElementById('subject-subtitle').textContent =
        `Professor: ${subject.professor_name} • Sem ${subject.semester}, Sec ${subject.section}`;

      document.getElementById('detail-pct').textContent = subject.percentageText;
      document.getElementById('detail-counts').textContent = `${subject.attended} / ${subject.conducted}`;
      document.getElementById('detail-status').textContent = subject.statusLabel;
      document.getElementById('detail-progress').innerHTML = renderProgressBar(subject.percentage);
      document.getElementById('detail-calc-explanation').textContent = subject.explanation;

      const tbody = document.getElementById('subject-sessions-body');
      if (sessions.length === 0) {
        tbody.innerHTML =
          '<tr><td colspan="5" class="empty-state">No finalized sessions conducted for this subject yet.</td></tr>';
      } else {
        tbody.innerHTML = sessions
          .map(
            (s) => `
          <tr>
            <td>#${escapeHtml(s.session_id)}</td>
            <td>${escapeHtml(formatDateTime(s.started_at))}</td>
            <td>${renderAttendanceBadge(s.effective_status, s.method)}</td>
            <td>${escapeHtml(s.effective_status === 'PRESENT' ? formatTimeOnly(s.marked_at) : '—')}</td>
            <td>
              ${escapeHtml(renderMethodLabel(s.method, s.effective_status))}
              ${s.correction_reason ? `<div class="small muted">Note: ${escapeHtml(s.correction_reason)}</div>` : ''}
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

  async function initHistoryPage() {
    const user = await window.AttendXAuth.requirePageAuth('STUDENT');
    if (!user) return;

    const alertEl = document.getElementById('page-alert');
    const subjectSelect = document.getElementById('filter-subject');
    const statusSelect = document.getElementById('filter-status');
    const tbody = document.getElementById('history-table-body');

    let subjectsPopulated = false;

    async function loadHistory() {
      const params = new URLSearchParams();
      if (subjectSelect.value) params.set('subjectId', subjectSelect.value);
      if (statusSelect.value) params.set('status', statusSelect.value);

      try {
        const data = await window.AttendXApi.get(`/api/student/history?${params.toString()}`);

        if (!subjectsPopulated) {
          (data.subjects || []).forEach((sub) => {
            const opt = document.createElement('option');
            opt.value = sub.subject_id;
            opt.textContent = `${sub.subject_code} – ${sub.subject_name}`;
            subjectSelect.appendChild(opt);
          });
          subjectsPopulated = true;
        }

        const records = data.records || [];
        if (records.length === 0) {
          tbody.innerHTML =
            '<tr><td colspan="5" class="empty-state">No attendance records match the selected filters.</td></tr>';
        } else {
          tbody.innerHTML = records
            .map(
              (r) => `
            <tr>
              <td><strong>${escapeHtml(r.subject_code)}</strong><br><span class="small muted">${escapeHtml(r.subject_name)}</span></td>
              <td>${escapeHtml(formatDateOnly(r.started_at))}</td>
              <td>${renderAttendanceBadge(r.effective_status, r.method)}</td>
              <td>${escapeHtml(r.effective_status === 'PRESENT' ? formatTimeOnly(r.marked_at) : '—')}</td>
              <td>
                ${escapeHtml(renderMethodLabel(r.method, r.effective_status))}
                ${r.correction_reason ? `<div class="small muted">Correction reason: ${escapeHtml(r.correction_reason)}</div>` : ''}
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

    subjectSelect.addEventListener('change', loadHistory);
    statusSelect.addEventListener('change', loadHistory);
    await loadHistory();
    refreshIcons();
  }

  async function initProfilePage() {
    const user = await window.AttendXAuth.requirePageAuth('STUDENT');
    if (!user) return;

    document.getElementById('profile-name').textContent = user.name;
    document.getElementById('profile-email').textContent = user.email;
    document.getElementById('profile-roll').textContent = user.student.roll_number;
    document.getElementById('profile-dept').textContent = user.student.department;
    document.getElementById('profile-sem').textContent = `Semester ${user.student.semester}`;
    document.getElementById('profile-sec').textContent = `Section ${user.student.section}`;
    document.getElementById('profile-status').textContent = user.account_status;
    document.getElementById('profile-created').textContent = formatDateOnly(user.created_at);
    refreshIcons();
  }

  return {
    initDashboard,
    initAttendancePage,
    initSubjectDetails,
    initHistoryPage,
    initProfilePage,
  };
})();
