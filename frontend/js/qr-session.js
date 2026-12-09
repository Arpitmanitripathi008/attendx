/**
 * Professor Live QR Session Controller
 * Displays dynamic QR code, refreshes token every ~20 seconds, shows live countdown,
 * polls live attendance roster, and closes session cleanly with confirmation.
 */
window.AttendXLiveSession = (function () {
  const { escapeHtml, formatDateTime, formatTimeOnly, getQueryParam, showAlert, renderAttendanceBadge, refreshIcons } =
    window.AttendXUtils;

  let sessionId = null;
  let refreshTimer = null;
  let countdownTimer = null;
  let rosterPollTimer = null;
  let refreshSeconds = 20;
  let secondsRemaining = 20;
  let isActive = false;

  function stopAllTimers() {
    if (refreshTimer) clearInterval(refreshTimer);
    if (countdownTimer) clearInterval(countdownTimer);
    if (rosterPollTimer) clearInterval(rosterPollTimer);
    refreshTimer = null;
    countdownTimer = null;
    rosterPollTimer = null;
  }

  function updateCountdownDisplay() {
    const textEl = document.getElementById('qr-countdown-text');
    const barEl = document.getElementById('qr-countdown-bar');
    if (textEl) {
      textEl.textContent = isActive
        ? `Refreshing in ${secondsRemaining}s`
        : 'Session closed';
    }
    if (barEl) {
      const pct = isActive ? Math.max(0, Math.min(100, (secondsRemaining / refreshSeconds) * 100)) : 0;
      barEl.style.width = `${pct}%`;
    }
  }

  async function refreshQr() {
    if (!sessionId || !isActive) return;

    const alertEl = document.getElementById('page-alert');
    const qrImg = document.getElementById('live-qr-image');
    const qrStatusLabel = document.getElementById('qr-refresh-status');

    try {
      if (qrStatusLabel) qrStatusLabel.textContent = 'Generating fresh QR token...';
      const data = await window.AttendXApi.post(
        `/api/professor/sessions/${encodeURIComponent(sessionId)}/refresh-qr`,
        {}
      );

      qrImg.src = data.qr.qrDataUrl;
      refreshSeconds = data.qr.refreshSeconds || 20;
      secondsRemaining = refreshSeconds;
      updateCountdownDisplay();

      if (qrStatusLabel) {
        qrStatusLabel.textContent = `Token active • Refreshes every ${refreshSeconds}s (server-verified)`;
      }

      const tokenPreview = document.getElementById('qr-token-preview');
      if (tokenPreview) {
        tokenPreview.textContent = data.qr.token;
      }
    } catch (err) {
      if (err.code === 'SESSION_CLOSED') {
        handleSessionClosedUI();
      } else {
        showAlert(alertEl, 'danger', err.message);
      }
    }
  }

  async function pollRoster() {
    if (!sessionId) return;
    try {
      const data = await window.AttendXApi.get(
        `/api/professor/sessions/${encodeURIComponent(sessionId)}/roster`
      );
      const { session, roster } = data;

      document.getElementById('live-count-badge').textContent =
        `${session.present_count} / ${session.enrolled_count} Present`;

      const listEl = document.getElementById('live-roster-body');
      if (roster.length === 0) {
        listEl.innerHTML = '<tr><td colspan="4" class="empty-state">No students enrolled.</td></tr>';
      } else {
        listEl.innerHTML = roster
          .map(
            (r) => `
          <tr>
            <td><strong>${escapeHtml(r.roll_number)}</strong></td>
            <td>${escapeHtml(r.name)}</td>
            <td>${renderAttendanceBadge(r.effective_status, r.method)}</td>
            <td>${escapeHtml(r.effective_status === 'PRESENT' ? formatTimeOnly(r.marked_at) : '—')}</td>
          </tr>
        `
          )
          .join('');
      }
    } catch (_err) {
      // Non-fatal background poll error
    }
  }

  function handleSessionClosedUI() {
    isActive = false;
    stopAllTimers();

    document.getElementById('session-status-badge').className = 'badge badge-neutral';
    document.getElementById('session-status-badge').textContent = 'CLOSED';
    document.getElementById('qr-active-area').classList.add('hidden');
    document.getElementById('qr-closed-area').classList.remove('hidden');
    document.getElementById('end-session-btn').classList.add('hidden');
    document.getElementById('manual-refresh-btn').classList.add('hidden');
    document.getElementById('open-roster-btn').classList.remove('hidden');
    updateCountdownDisplay();
  }

  async function initLiveSessionPage() {
    const user = await window.AttendXAuth.requirePageAuth('PROFESSOR');
    if (!user) return;
    window.AttendXUtils.initSidebarToggle();

    const alertEl = document.getElementById('page-alert');
    sessionId = getQueryParam('sessionId');

    if (!sessionId) {
      showAlert(alertEl, 'warning', 'No session ID specified. Start a session from Subjects or Sessions.');
      return;
    }

    try {
      const detail = await window.AttendXApi.get(
        `/api/professor/sessions/${encodeURIComponent(sessionId)}`
      );
      const { session, config } = detail;

      document.getElementById('live-subject-title').textContent =
        `${session.subject_code} – ${session.subject_name}`;
      document.getElementById('live-session-meta').textContent =
        `Session #${session.session_id} • Sem ${session.semester} Sec ${session.section} • Started ${formatDateTime(session.started_at)}`;
      document.getElementById('open-roster-btn').href =
        `/professor/roster.html?sessionId=${encodeURIComponent(session.session_id)}`;

      refreshSeconds = (config && config.refreshSeconds) || 20;

      if (session.status !== 'ACTIVE') {
        handleSessionClosedUI();
        await pollRoster();
        refreshIcons();
        return;
      }

      isActive = true;
      await refreshQr();
      await pollRoster();

      // Countdown ticker every 1 second
      countdownTimer = setInterval(() => {
        if (!isActive) return;
        secondsRemaining = Math.max(0, secondsRemaining - 1);
        updateCountdownDisplay();
      }, 1000);

      // Periodic QR token refresh every refreshSeconds (20s)
      refreshTimer = setInterval(() => {
        if (isActive) {
          refreshQr();
        }
      }, refreshSeconds * 1000);

      // Live attendance roster poll every 5 seconds
      rosterPollTimer = setInterval(pollRoster, 5000);

      document.getElementById('manual-refresh-btn').addEventListener('click', refreshQr);

      // End session confirmation modal
      const endBtn = document.getElementById('end-session-btn');
      const endModal = document.getElementById('end-session-modal');
      const cancelEndBtn = document.getElementById('cancel-end-btn');
      const confirmEndBtn = document.getElementById('confirm-end-btn');

      endBtn.addEventListener('click', () => {
        endModal.classList.remove('hidden');
      });

      cancelEndBtn.addEventListener('click', () => {
        endModal.classList.add('hidden');
      });

      confirmEndBtn.addEventListener('click', async () => {
        confirmEndBtn.disabled = true;
        confirmEndBtn.textContent = 'Closing...';
        try {
          const res = await window.AttendXApi.post(
            `/api/professor/sessions/${encodeURIComponent(sessionId)}/close`,
            {}
          );
          endModal.classList.add('hidden');
          handleSessionClosedUI();
          await pollRoster();
          showAlert(alertEl, 'success', res.message);
        } catch (err) {
          endModal.classList.add('hidden');
          showAlert(alertEl, 'danger', err.message);
        } finally {
          confirmEndBtn.disabled = false;
          confirmEndBtn.textContent = 'Yes, End Session';
        }
      });

      refreshIcons();
    } catch (err) {
      showAlert(alertEl, 'danger', err.message);
    }
  }

  return {
    initLiveSessionPage,
  };
})();
