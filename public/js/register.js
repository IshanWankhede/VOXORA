'use strict';

(function initRegisterForm() {
  const form = document.getElementById('register-form');
  const errorEl = document.getElementById('register-error');
  const submitBtn = document.getElementById('register-submit');
  const passwordInput = document.getElementById('register-password');
  const confirmInput = document.getElementById('register-confirm');
  const reqLength = document.getElementById('req-length');
  const reqMatch = document.getElementById('req-match');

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

  function updateRequirements() {
    const pw = passwordInput ? String(passwordInput.value || '') : '';
    const cf = confirmInput ? String(confirmInput.value || '') : '';
    if (reqLength) {
      reqLength.classList.toggle('is-met', pw.length >= 12);
    }
    if (reqMatch) {
      reqMatch.classList.toggle('is-met', pw.length >= 12 && pw === cf);
    }
  }

  if (passwordInput) {
    passwordInput.addEventListener('input', updateRequirements);
  }
  if (confirmInput) {
    confirmInput.addEventListener('input', updateRequirements);
  }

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

    const name = String(form.elements.name.value || '').trim();
    const email = String(form.elements.email.value || '').trim();
    const password = String(form.elements.password.value || '');
    const confirmPassword = String(form.elements.confirmPassword.value || '');
    const acceptTerms = Boolean(form.elements.acceptTerms && form.elements.acceptTerms.checked);
    const csrfInput = form.elements._csrf;
    const csrfToken = csrfInput ? String(csrfInput.value || '') : '';

    if (!name) {
      showError('Please enter your full name.');
      return;
    }
    if (!email || !email.includes('@')) {
      showError('Please enter a valid email address.');
      return;
    }
    if (password.length < 12) {
      showError('Password must be at least 12 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      showError('Passwords do not match.');
      return;
    }
    if (!acceptTerms) {
      showError('You must accept the Terms and Conditions to create an account.');
      return;
    }

    submitBtn.disabled = true;
    emitState('submitting');

    try {
      const response = await fetch('/api/v1/auth/register', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrfToken,
        },
        body: JSON.stringify({
          name,
          email,
          password,
          confirmPassword,
          acceptTerms,
        }),
      });

      if (response.ok) {
        emitState('success');
        let target = '/?welcome=1';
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

      let message = 'Unable to create account. Please verify your details and try again.';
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
      showError('Network error while creating your account. Please try again.');
    } finally {
      submitBtn.disabled = false;
    }
  });
})();
