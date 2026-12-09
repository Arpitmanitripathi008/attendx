/**
 * Authentication helpers: login form, role-based page protection, and logout.
 */
window.AttendXAuth = (function () {
  const ROLE_HOME = {
    STUDENT: '/student/dashboard.html',
    PROFESSOR: '/professor/dashboard.html',
    ADMIN: '/admin/dashboard.html',
  };

  /**
   * Ensures the visitor is logged in with the expected role.
   * Redirects to /login.html if unauthenticated or to their own role home if mismatched.
   */
  async function requirePageAuth(expectedRole) {
    try {
      const res = await window.AttendXApi.get('/api/auth/me');
      const user = res.user;
      if (!user) {
        window.location.href = '/login.html';
        return null;
      }

      if (expectedRole && user.role !== expectedRole) {
        window.location.href = ROLE_HOME[user.role] || '/login.html';
        return null;
      }

      const nameEl = document.getElementById('nav-user-name');
      if (nameEl) {
        if (user.role === 'STUDENT' && user.student) {
          nameEl.textContent = `${user.name} (${user.student.roll_number})`;
        } else {
          nameEl.textContent = user.name;
        }
      }

      attachLogoutHandlers();
      return user;
    } catch (_err) {
      window.location.href = '/login.html';
      return null;
    }
  }

  function attachLogoutHandlers() {
    const logoutBtns = document.querySelectorAll('[data-logout-btn]');
    logoutBtns.forEach((btn) => {
      if (btn.dataset.boundLogout === '1') return;
      btn.dataset.boundLogout = '1';
      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        try {
          await window.AttendXApi.post('/api/auth/logout', {});
        } catch (_err) {
          // Proceed to login screen even if session already expired
        }
        window.location.href = '/login.html';
      });
    });
  }

  async function initLoginPage() {
    // If already logged in, redirect straight to role dashboard
    try {
      const me = await window.AttendXApi.get('/api/auth/me');
      if (me && me.user && ROLE_HOME[me.user.role]) {
        window.location.href = ROLE_HOME[me.user.role];
        return;
      }
    } catch (_notLoggedIn) {
      // Expected for unauthenticated visitors
    }

    const form = document.getElementById('login-form');
    const emailInput = document.getElementById('email');
    const passwordInput = document.getElementById('password');
    const alertBox = document.getElementById('login-alert');
    const submitBtn = document.getElementById('login-submit-btn');

    document.querySelectorAll('[data-demo-email]').forEach((btn) => {
      btn.addEventListener('click', () => {
        emailInput.value = btn.dataset.demoEmail;
        passwordInput.value = btn.dataset.demoPassword;
        window.AttendXUtils.hideAlert(alertBox);
      });
    });

    if (!form) return;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      window.AttendXUtils.hideAlert(alertBox);

      const email = emailInput.value.trim();
      const password = passwordInput.value;

      if (!email || !password) {
        window.AttendXUtils.showAlert(alertBox, 'warning', 'Please enter both email and password.');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Signing in...';

      try {
        const res = await window.AttendXApi.post('/api/auth/login', { email, password });
        const nextUrl = window.AttendXUtils.getQueryParam('next');
        if (nextUrl && nextUrl.startsWith('/')) {
          window.location.href = nextUrl;
        } else {
          window.location.href = res.redirectTo || ROLE_HOME[res.user.role] || '/login.html';
        }
      } catch (err) {
        window.AttendXUtils.showAlert(
          alertBox,
          'danger',
          err.message || 'Unable to sign in. Please verify your credentials.'
        );
        submitBtn.disabled = false;
        submitBtn.textContent = 'Sign In';
      }
    });
  }

  return {
    requirePageAuth,
    attachLogoutHandlers,
    initLoginPage,
    ROLE_HOME,
  };
})();
