'use strict';

(function initResendVerification() {
  const btn = document.getElementById('resend-verification-btn');
  const statusEl = document.getElementById('resend-verification-status');
  if (!btn) {
    return;
  }

  function getCsrfToken() {
    const meta = document.querySelector('meta[name="csrf-token"]');
    return meta ? meta.getAttribute('content') || '' : '';
  }

  btn.addEventListener('click', async () => {
    btn.disabled = true;
    if (statusEl) {
      statusEl.hidden = true;
    }
    try {
      const response = await fetch('/api/v1/auth/verify-email/resend', {
        method: 'POST',
        headers: {
          'X-CSRF-Token': getCsrfToken(),
        },
      });
      const payload = await response.json().catch(() => ({}));
      if (statusEl) {
        if (response.ok) {
          statusEl.textContent =
            payload.data && payload.data.alreadyVerified
              ? 'Your email is already verified.'
              : 'Verification email sent. Check your inbox.';
          statusEl.className = 'notice';
        } else {
          statusEl.textContent =
            (payload.error && payload.error.message) || 'Unable to send verification email.';
          statusEl.className = 'notice notice-danger';
        }
        statusEl.hidden = false;
      }
    } catch {
      if (statusEl) {
        statusEl.textContent = 'Network error while sending verification email.';
        statusEl.className = 'notice notice-danger';
        statusEl.hidden = false;
      }
    } finally {
      btn.disabled = false;
    }
  });
})();
