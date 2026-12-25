'use strict';

(function initLoginForm() {
  const form = document.getElementById('login-form');
  const errorEl = document.getElementById('login-error');
  const submitBtn = document.getElementById('login-submit');

  if (!form || !errorEl || !submitBtn) {
    return;
  }

  function showError(message) {
    errorEl.textContent = message;
    errorEl.hidden = false;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorEl.hidden = true;
    submitBtn.disabled = true;

    const email = String(form.elements.email.value || '').trim();
    const password = String(form.elements.password.value || '');
    const csrfInput = form.elements._csrf;
    const csrfToken = csrfInput ? String(csrfInput.value || '') : '';

    try {
      const response = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrfToken,
        },
        body: JSON.stringify({ email, password }),
      });

      if (response.ok) {
        window.location.assign('/');
        return;
      }

      let message = 'Unable to sign in. Please check your credentials and try again.';
      try {
        const payload = await response.json();
        if (payload && payload.error && typeof payload.error.message === 'string') {
          message = payload.error.message;
        }
      } catch {
        // Keep safe generic message
      }
      showError(message);
    } catch {
      showError('Network error while signing in. Please try again.');
    } finally {
      submitBtn.disabled = false;
    }
  });
})();
