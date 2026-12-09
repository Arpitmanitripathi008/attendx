const crypto = require('crypto');
const QRCode = require('qrcode');

/**
 * Generates a cryptographically random URL-safe token.
 */
function generateRawToken() {
  return crypto.randomBytes(24).toString('base64url');
}

/**
 * Hashes a raw token using SHA-256 so raw tokens are never stored in SQLite.
 */
function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

/**
 * Extracts raw token from either a scanned URL (?token=...) or a direct token string.
 */
function extractTokenFromScan(scannedText) {
  if (!scannedText || typeof scannedText !== 'string') {
    return '';
  }

  const trimmed = scannedText.trim();
  if (!trimmed) {
    return '';
  }

  // If QR encodes an attendance URL such as http://host/student/scan.html?token=XYZ
  if (trimmed.includes('token=')) {
    try {
      const parsed = new URL(trimmed);
      const tokenParam = parsed.searchParams.get('token');
      if (tokenParam) {
        return tokenParam.trim();
      }
    } catch (_err) {
      // Fallback if only a relative path or query string was scanned
      const match = trimmed.match(/[?&]token=([^&]+)/);
      if (match && match[1]) {
        return decodeURIComponent(match[1]).trim();
      }
    }
  }

  return trimmed;
}

/**
 * Generates a high-contrast PNG data URL for the QR code payload.
 */
async function generateQrDataUrl(payload) {
  return QRCode.toDataURL(payload, {
    errorCorrectionLevel: 'M',
    margin: 2,
    width: 360,
    color: {
      dark: '#252B28',
      light: '#FFFFFF',
    },
  });
}

module.exports = {
  generateRawToken,
  hashToken,
  extractTokenFromScan,
  generateQrDataUrl,
};
