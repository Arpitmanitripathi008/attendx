/**
 * Student QR Scanner Module
 * Uses Html5Qrcode for camera scanning, prevents duplicate simultaneous requests,
 * handles camera/network/token errors cleanly, and supports ?token= URL links.
 */
window.AttendXScanner = (function () {
  const { showAlert, hideAlert, getQueryParam, refreshIcons } = window.AttendXUtils;

  let html5QrCode = null;
  let isScanning = false;
  let isSubmitting = false;

  async function submitToken(rawValue) {
    if (isSubmitting) return;

    const statusAlert = document.getElementById('scan-result-alert');
    const manualSubmitBtn = document.getElementById('manual-token-submit');
    const token = (rawValue || '').trim();

    if (!token) {
      showAlert(statusAlert, 'warning', 'Please scan a valid QR code or enter an attendance token.');
      return;
    }

    isSubmitting = true;
    if (manualSubmitBtn) manualSubmitBtn.disabled = true;
    showAlert(statusAlert, 'info', 'Validating attendance token with server...');

    try {
      const res = await window.AttendXApi.post('/api/student/scan', { token });
      showAlert(statusAlert, 'success', res.message);
      await stopCamera();
    } catch (err) {
      let alertType = 'danger';
      if (err.code === 'DUPLICATE_ATTENDANCE') {
        alertType = 'warning';
      } else if (err.code === 'TOKEN_EXPIRED') {
        alertType = 'warning';
      }
      showAlert(statusAlert, alertType, err.message || 'Could not record attendance.');
    } finally {
      isSubmitting = false;
      if (manualSubmitBtn) manualSubmitBtn.disabled = false;
    }
  }

  async function startCamera() {
    const statusAlert = document.getElementById('scan-result-alert');
    const startBtn = document.getElementById('start-scan-btn');
    const stopBtn = document.getElementById('stop-scan-btn');
    const placeholder = document.getElementById('scanner-placeholder');

    if (isScanning) return;

    if (!window.Html5Qrcode) {
      showAlert(
        statusAlert,
        'danger',
        'QR scanning library failed to load. Please refresh the page or use the token field below.'
      );
      return;
    }

    hideAlert(statusAlert);

    try {
      if (!html5QrCode) {
        html5QrCode = new window.Html5Qrcode('qr-reader');
      }

      if (placeholder) placeholder.classList.add('hidden');
      startBtn.disabled = true;

      await html5QrCode.start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: { width: 220, height: 220 },
        },
        async (decodedText) => {
          if (isSubmitting) return;
          await submitToken(decodedText);
        },
        () => {
          // Ignore per-frame decode misses while camera seeks a QR code
        }
      );

      isScanning = true;
      startBtn.classList.add('hidden');
      stopBtn.classList.remove('hidden');
    } catch (err) {
      startBtn.disabled = false;
      if (placeholder) placeholder.classList.remove('hidden');

      const msg = String(err && err.message ? err.message : err || '');
      if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('notallowed')) {
        showAlert(
          statusAlert,
          'danger',
          'Camera permission was denied. Please allow camera access in your browser settings and tap Start Camera again.'
        );
      } else if (!window.isSecureContext && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
        showAlert(
          statusAlert,
          'warning',
          'Browser camera access requires HTTPS (or localhost). For local testing on another device, open over HTTPS or paste the attendance token below.'
        );
      } else {
        showAlert(
          statusAlert,
          'danger',
          'Unable to start camera on this device. Ensure a camera is connected and not used by another app.'
        );
      }
    }
  }

  async function stopCamera() {
    const startBtn = document.getElementById('start-scan-btn');
    const stopBtn = document.getElementById('stop-scan-btn');
    const placeholder = document.getElementById('scanner-placeholder');

    if (html5QrCode && isScanning) {
      try {
        await html5QrCode.stop();
      } catch (_err) {
        // Ignore stop errors
      }
    }
    isScanning = false;
    if (startBtn) {
      startBtn.disabled = false;
      startBtn.classList.remove('hidden');
    }
    if (stopBtn) stopBtn.classList.add('hidden');
    if (placeholder) placeholder.classList.remove('hidden');
  }

  async function initScanPage() {
    const user = await window.AttendXAuth.requirePageAuth('STUDENT');
    if (!user) return;

    const startBtn = document.getElementById('start-scan-btn');
    const stopBtn = document.getElementById('stop-scan-btn');
    const manualForm = document.getElementById('manual-token-form');
    const manualInput = document.getElementById('manual-token-input');

    startBtn.addEventListener('click', startCamera);
    stopBtn.addEventListener('click', stopCamera);

    manualForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      await submitToken(manualInput.value);
    });

    // If student scanned using native phone camera app and opened ?token=...
    const urlToken = getQueryParam('token');
    if (urlToken) {
      manualInput.value = urlToken;
      await submitToken(urlToken);
    }

    refreshIcons();
  }

  return {
    initScanPage,
  };
})();
