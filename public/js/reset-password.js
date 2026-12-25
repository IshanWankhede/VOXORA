'use strict';

(function initResetPasswordForm() {
  const form = document.getElementById('reset-form');
  const errorEl = document.getElementById('reset-error');
  const successEl = document.getElementById('reset-success');
  const submitBtn = document.getElementById('reset-submit');

  if (!form || !errorEl || !successEl || !submitBtn) {
    return;
  }

  document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-toggle-password');
      const input = targetId ? document.getElementById(targetId) : null;
      if (!input) {
        return;
      }
      const nextType = input.type === 'password' ? 'text' : 'password';
      input.type = nextType;
      const shown = nextType === 'text';
      btn.textContent = shown ? 'Hide' : 'Show';
      btn.setAttribute('aria-pressed', shown ? 'true' : 'false');
    });
  });

  function emitState(state) {
    if (window.VoxoraAuthStage && typeof window.VoxoraAuthStage.emitAuthState === 'function') {
      window.VoxoraAuthStage.emitAuthState(state);
    }
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorEl.hidden = true;
    successEl.hidden = true;

    const token = form.elements.token ? String(form.elements.token.value || '') : '';
    const newPassword = String(form.elements.newPassword.value || '');
    const confirmPassword = String(form.elements.confirmPassword.value || '');
    const csrfToken = form.elements._csrf ? String(form.elements._csrf.value || '') : '';

    if (newPassword.length < 12) {
      errorEl.textContent = 'New password must be at least 12 characters long.';
      errorEl.hidden = false;
      return;
    }
    if (newPassword !== confirmPassword) {
      errorEl.textContent = 'Passwords do not match.';
      errorEl.hidden = false;
      return;
    }

    submitBtn.disabled = true;
    emitState('submitting');
    try {
      const response = await fetch('/api/v1/auth/reset-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrfToken,
        },
        body: JSON.stringify({ token, newPassword, confirmPassword }),
      });
      const payload = await response.json().catch(() => ({}));
      if (response.ok) {
        emitState('success');
        successEl.textContent =
          (payload.data && payload.data.message) || 'Your password has been reset.';
        successEl.hidden = false;
        form.reset();
        window.setTimeout(() => window.location.assign('/login'), 1500);
        return;
      }
      errorEl.textContent =
        (payload.error && payload.error.message) || 'Reset link is invalid or has expired.';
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
