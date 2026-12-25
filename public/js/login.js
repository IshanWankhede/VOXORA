'use strict';

(function initLoginForm() {
  const form = document.getElementById('login-form');
  const errorEl = document.getElementById('login-error');
  const submitBtn = document.getElementById('login-submit');

  if (!form || !errorEl || !submitBtn) {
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

  function showError(message) {
    errorEl.textContent = message;
    errorEl.hidden = false;
    emitState('error');
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorEl.hidden = true;
    submitBtn.disabled = true;
    emitState('submitting');

    const email = String(form.elements.email.value || '').trim();
    const password = String(form.elements.password.value || '');
    const rememberMe = Boolean(form.elements.rememberMe && form.elements.rememberMe.checked);
    const nextInput = form.elements.next;
    const next = nextInput ? String(nextInput.value || '/') : '/';
    const csrfInput = form.elements._csrf;
    const csrfToken = csrfInput ? String(csrfInput.value || '') : '';

    try {
      const response = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrfToken,
        },
        body: JSON.stringify({ email, password, rememberMe, next }),
      });

      if (response.ok) {
        emitState('success');
        let target = '/';
        try {
          const payload = await response.json();
          if (payload && payload.data && typeof payload.data.redirectTo === 'string') {
            target = payload.data.redirectTo;
          }
        } catch {
          // Default to dashboard
        }
        window.location.assign(target);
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
