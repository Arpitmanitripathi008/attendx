/**
 * Shared UI and calculation helpers for AttendX frontend pages.
 */
window.AttendXUtils = (function () {
  function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDateTime(isoString) {
    if (!isoString) return '—';
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function formatDateOnly(isoString) {
    if (!isoString) return '—';
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }

  function formatTimeOnly(isoString) {
    if (!isoString) return '—';
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }

  function getQueryParam(name) {
    const params = new URLSearchParams(window.location.search);
    return params.get(name);
  }

  function showAlert(containerOrId, type, message) {
    const el =
      typeof containerOrId === 'string'
        ? document.getElementById(containerOrId)
        : containerOrId;
    if (!el) return;

    const validTypes = ['success', 'warning', 'danger', 'info'];
    const safeType = validTypes.includes(type) ? type : 'info';
    el.className = `alert alert-${safeType}`;
    el.textContent = message;
    el.classList.remove('hidden');
  }

  function hideAlert(containerOrId) {
    const el =
      typeof containerOrId === 'string'
        ? document.getElementById(containerOrId)
        : containerOrId;
    if (!el) return;
    el.classList.add('hidden');
  }

  function renderAttendanceBadge(status, method) {
    if (status === 'PRESENT') {
      if (method === 'MANUAL_CORRECTION') {
        return '<span class="badge badge-warning">Present (Manual Correction)</span>';
      }
      return '<span class="badge badge-success">Present</span>';
    }
    return '<span class="badge badge-danger">Absent</span>';
  }

  function renderMethodLabel(method, status) {
    if (status !== 'PRESENT') return 'Not Marked';
    if (method === 'MANUAL_CORRECTION') return 'Manual Correction';
    if (method === 'QR') return 'QR Scan';
    return '—';
  }

  function renderProgressBar(percentage) {
    if (percentage === null || percentage === undefined) {
      return `
        <div class="progress-track">
          <div class="progress-fill" style="width: 0%"></div>
        </div>
      `;
    }
    const clamped = Math.max(0, Math.min(100, Number(percentage)));
    let colorClass = '';
    if (clamped < 60) colorClass = 'danger';
    else if (clamped < 75) colorClass = 'warning';

    return `
      <div class="progress-track">
        <div class="progress-fill ${colorClass}" style="width: ${clamped}%"></div>
      </div>
    `;
  }

  /**
   * Client-side 75% attendance helper matching the backend formula.
   */
  function compute75Simulator(attended, conducted) {
    const A = Math.max(0, Number(attended) || 0);
    const C = Math.max(0, Number(conducted) || 0);
    if (C === 0) {
      return {
        percentageText: 'N/A',
        requiredClasses: 0,
        canMissClasses: 0,
        explanation: 'No classes conducted yet.',
      };
    }
    const pct = Number(((A / C) * 100).toFixed(2));
    const requiredClasses = Math.max(0, 3 * C - 4 * A);
    const canMissClasses = requiredClasses === 0 ? Math.max(0, Math.floor((4 * A - 3 * C) / 3)) : 0;

    let explanation = '';
    if (pct < 75) {
      explanation = `Attend ${requiredClasses} consecutive future ${requiredClasses === 1 ? 'class' : 'classes'} to reach 75%.`;
    } else if (canMissClasses === 0) {
      explanation = 'You are at or just above 75%. Missing the next class will drop you below 75%.';
    } else {
      explanation = `You can miss up to ${canMissClasses} consecutive ${canMissClasses === 1 ? 'class' : 'classes'} while staying at or above 75%.`;
    }

    return {
      percentage: pct,
      percentageText: `${pct}%`,
      requiredClasses,
      canMissClasses,
      explanation,
    };
  }

  function initSidebarToggle() {
    const menuBtn = document.getElementById('mobile-menu-btn');
    const sidebar = document.getElementById('app-sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    if (!menuBtn || !sidebar || !backdrop) return;

    const closeMenu = () => {
      sidebar.classList.remove('open');
      backdrop.classList.remove('open');
    };

    menuBtn.addEventListener('click', () => {
      sidebar.classList.toggle('open');
      backdrop.classList.toggle('open');
    });

    backdrop.addEventListener('click', closeMenu);
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  return {
    escapeHtml,
    formatDateTime,
    formatDateOnly,
    formatTimeOnly,
    getQueryParam,
    showAlert,
    hideAlert,
    renderAttendanceBadge,
    renderMethodLabel,
    renderProgressBar,
    compute75Simulator,
    initSidebarToggle,
    refreshIcons,
  };
})();
