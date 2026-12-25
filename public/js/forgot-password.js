'use strict';

(function initForgotPasswordForm() {
  const form = document.getElementById('forgot-form');
  const errorEl = document.getElementById('forgot-error');
  const successEl = document.getElementById('forgot-success');
  const submitBtn = document.getElementById('forgot-submit');

  if (!form || !errorEl || !successEl || !submitBtn) {
    return;
  }

  function emitState(state) {
    if (window.VoxoraAuthStage && typeof window.VoxoraAuthStage.emitAuthState === 'function') {
      window.VoxoraAuthStage.emitAuthState(state);
    }
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorEl.hidden = true;
    successEl.hidden = true;

    const email = String(form.elements.email.value || '').trim();
    const csrfToken = form.elements._csrf ? String(form.elements._csrf.value || '') : '';
    if (!email || !email.includes('@')) {
      errorEl.textContent = 'Please enter a valid email address.';
      errorEl.hidden = false;
      return;
    }

    submitBtn.disabled = true;
    emitState('submitting');
    try {
      const response = await fetch('/api/v1/auth/forgot-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrfToken,
        },
        body: JSON.stringify({ email }),
      });
      const payload = await response.json().catch(() => ({}));
      if (response.ok) {
        emitState('success');
        successEl.textContent =
          (payload.data && payload.data.message) ||
          'If an account with that email exists, a password reset link has been sent.';
        successEl.hidden = false;
        form.reset();
        return;
      }
      errorEl.textContent =
        (payload.error && payload.error.message) || 'Unable to process request right now.';
      errorEl.hidden = false;
      emitState('error');
    } catch {
      errorEl.textContent = 'Network error. Please try again.';
      errorEl.hidden = false;
    } finally {
      submitBtn.disabled = false;
    }
  });
})();
