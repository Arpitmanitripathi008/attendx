/**
 * AttendX API Client
 * Provides a clean wrapper around the Fetch API for communicating with the Express backend.
 */
window.AttendXApi = (function () {
  async function request(url, options = {}) {
    const fetchOptions = {
      method: options.method || 'GET',
      credentials: 'same-origin',
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
    };

    if (options.body !== undefined) {
      fetchOptions.body = JSON.stringify(options.body);
    }

    let response;
    try {
      response = await fetch(url, fetchOptions);
    } catch (_networkErr) {
      const error = new Error('Network error: unable to reach the AttendX server.');
      error.code = 'NETWORK_ERROR';
      error.status = 0;
      throw error;
    }

    let data = null;
    try {
      data = await response.json();
    } catch (_parseErr) {
      data = { success: false, message: 'Unexpected response from server.' };
    }

    if (!response.ok) {
      const error = new Error(data.message || `Request failed (${response.status})`);
      error.code = data.code || 'REQUEST_FAILED';
      error.status = response.status;
      error.data = data;
      throw error;
    }

    return data;
  }

  return {
    get: (url) => request(url, { method: 'GET' }),
    post: (url, body) => request(url, { method: 'POST', body }),
    put: (url, body) => request(url, { method: 'PUT', body }),
    patch: (url, body) => request(url, { method: 'PATCH', body }),
    delete: (url) => request(url, { method: 'DELETE' }),
  };
})();
