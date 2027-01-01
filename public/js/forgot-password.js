'use strict';

(function initForgotPasswordOtpFlow() {
  const panel = document.querySelector('.auth-panel');
  const headingEl = document.getElementById('forgot-heading');
  const subtitleEl = document.getElementById('forgot-subtitle');
  const errorEl = document.getElementById('forgot-error');
  const statusEl = document.getElementById('forgot-status');
  const csrfInput = document.getElementById('forgot-csrf');

  const emailForm = document.getElementById('forgot-form');
  const emailInput = document.getElementById('forgot-email');
  const submitBtn = document.getElementById('forgot-submit');

  const otpForm = document.getElementById('forgot-otp-form');
  const otpBoxes = Array.from(document.querySelectorAll('#forgot-otp-form .otp-box'));
  const otpVerifyBtn = document.getElementById('forgot-otp-verify-btn');
  const resendBtn = document.getElementById('forgot-resend-btn');
  const countdownEl = document.getElementById('forgot-countdown');
  const changeEmailBtn = document.getElementById('forgot-change-email-btn');

  const resetForm = document.getElementById('forgot-reset-form');
  const newPasswordInput = document.getElementById('forgot-new-password');
  const confirmPasswordInput = document.getElementById('forgot-confirm-password');
  const reqLength = document.getElementById('forgot-req-length');
  const reqMatch = document.getElementById('forgot-req-match');
  const resetSubmitBtn = document.getElementById('forgot-reset-submit');

  if (!panel || !emailForm || !errorEl || !submitBtn) {
    return;
  }

  let activeEmail =
    panel.getAttribute('data-verified-email') ||
    panel.getAttribute('data-pending-email') ||
    '';
  let cooldownTimer = null;
  let cooldownRemaining = 0;

  function emitState(state) {
    if (window.VoxoraAuthStage && typeof window.VoxoraAuthStage.emitAuthState === 'function') {
      window.VoxoraAuthStage.emitAuthState(state);
    }
  }

  function clearAlerts() {
    errorEl.hidden = true;
    if (statusEl) statusEl.hidden = true;
  }

  function showError(message) {
    if (statusEl) statusEl.hidden = true;
    errorEl.textContent = message;
    errorEl.hidden = false;
    emitState('error');
  }

  function showStatus(message) {
    errorEl.hidden = true;
    if (statusEl) {
      statusEl.textContent = message;
      statusEl.hidden = false;
    }
  }

  function getCsrfToken() {
    return csrfInput ? String(csrfInput.value || '') : '';
  }

  function setStep(step, maskedEmail) {
    emailForm.hidden = step !== 'email';
    if (otpForm) otpForm.hidden = step !== 'otp';
    if (resetForm) resetForm.hidden = step !== 'password';

    if (step === 'email') {
      if (headingEl) headingEl.textContent = 'Forgot Password';
      if (subtitleEl) {
        subtitleEl.textContent = 'Enter your registered email to receive a 6-digit password reset code.';
      }
      if (emailInput) emailInput.focus();
    } else if (step === 'otp') {
      if (headingEl) headingEl.textContent = 'Check your inbox';
      if (subtitleEl) {
        subtitleEl.textContent = `We've sent a password reset code to ${maskedEmail || activeEmail}.`;
      }
      otpBoxes.forEach((b) => {
        b.value = '';
      });
      if (otpBoxes[0]) otpBoxes[0].focus();
    } else if (step === 'password') {
      if (headingEl) headingEl.textContent = 'Set new password';
      if (subtitleEl) {
        subtitleEl.textContent = 'Code verified. Choose a new password for your account.';
      }
      if (newPasswordInput) newPasswordInput.focus();
    }
  }

  function startCooldown(seconds) {
    if (cooldownTimer) {
      window.clearInterval(cooldownTimer);
      cooldownTimer = null;
    }
    cooldownRemaining = Math.max(0, Number(seconds) || 0);
    function renderCooldown() {
      if (!resendBtn || !countdownEl) {
        return;
      }
      if (cooldownRemaining > 0) {
        resendBtn.disabled = true;
        countdownEl.textContent = `Resend in ${cooldownRemaining}s`;
      } else {
        resendBtn.disabled = false;
        countdownEl.textContent = '';
        if (cooldownTimer) {
          window.clearInterval(cooldownTimer);
          cooldownTimer = null;
        }
      }
    }
    renderCooldown();
    if (cooldownRemaining > 0) {
      cooldownTimer = window.setInterval(() => {
        cooldownRemaining -= 1;
        renderCooldown();
      }, 1000);
    }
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

  otpBoxes.forEach((box, idx) => {
    box.addEventListener('input', () => {
      const digits = String(box.value || '').replace(/\D/g, '');
      if (digits.length > 1) {
        digits
          .slice(0, otpBoxes.length)
          .split('')
          .forEach((d, offset) => {
            if (otpBoxes[offset]) otpBoxes[offset].value = d;
          });
        const nextFocus = otpBoxes[Math.min(digits.length, otpBoxes.length - 1)];
        if (nextFocus) nextFocus.focus();
        return;
      }
      box.value = digits;
      if (digits && idx < otpBoxes.length - 1) {
        otpBoxes[idx + 1].focus();
      }
    });

    box.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !box.value && idx > 0) {
        otpBoxes[idx - 1].focus();
        otpBoxes[idx - 1].value = '';
      } else if (e.key === 'ArrowLeft' && idx > 0) {
        otpBoxes[idx - 1].focus();
      } else if (e.key === 'ArrowRight' && idx < otpBoxes.length - 1) {
        otpBoxes[idx + 1].focus();
      }
    });

    box.addEventListener('paste', (e) => {
      const pasted = (e.clipboardData && e.clipboardData.getData('text')) || '';
      const digits = pasted.replace(/\D/g, '').slice(0, otpBoxes.length);
      if (digits.length > 0) {
        e.preventDefault();
        digits.split('').forEach((d, offset) => {
          if (otpBoxes[offset]) otpBoxes[offset].value = d;
        });
        const last = otpBoxes[Math.min(digits.length - 1, otpBoxes.length - 1)];
        if (last) last.focus();
      }
    });
  });

  async function requestResetOtp(email) {
    const response = await fetch('/api/v1/auth/password-reset/otp/request', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': getCsrfToken(),
      },
      body: JSON.stringify({ email }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const retry =
        payload.error &&
        payload.error.details &&
        payload.error.details[0] &&
        payload.error.details[0].retryAfterSeconds;
      if (retry) {
        startCooldown(retry);
      }
      throw new Error(
        (payload.error && payload.error.message) || 'Unable to process request right now.'
      );
    }
    return payload.data || {};
  }

  emailForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearAlerts();
    const email = String((emailInput && emailInput.value) || '').trim();
    if (!email || !email.includes('@')) {
      showError('Please enter a valid email address.');
      return;
    }

    submitBtn.disabled = true;
    emitState('submitting');
    try {
      const data = await requestResetOtp(email);
      activeEmail = email;
      setStep('otp', data.maskedEmail || email);
      startCooldown(data.cooldownSeconds || 60);
      emitState('focus');
    } catch (err) {
      showError(err.message || 'Unable to process request right now.');
    } finally {
      submitBtn.disabled = false;
    }
  });

  if (otpForm) {
    otpForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearAlerts();
      const otp = otpBoxes.map((b) => String(b.value || '').trim()).join('');
      if (!/^\d{6}$/.test(otp)) {
        showError('Please enter the complete 6-digit reset code.');
        return;
      }
      if (otpVerifyBtn) otpVerifyBtn.disabled = true;
      emitState('submitting');
      try {
        const response = await fetch('/api/v1/auth/password-reset/otp/verify', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': getCsrfToken(),
          },
          body: JSON.stringify({ email: activeEmail, otp }),
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          showError(
            (payload.error && payload.error.message) || 'Invalid or expired reset code.'
          );
          return;
        }
        activeEmail = (payload.data && payload.data.email) || activeEmail;
        setStep('password');
        showStatus('Code verified. Set your new password below.');
        emitState('focus');
      } catch {
        showError('Network error while verifying code. Please try again.');
      } finally {
        if (otpVerifyBtn) otpVerifyBtn.disabled = false;
      }
    });
  }

  if (resendBtn) {
    resendBtn.addEventListener('click', async () => {
      if (!activeEmail) return;
      clearAlerts();
      resendBtn.disabled = true;
      try {
        const data = await requestResetOtp(activeEmail);
        showStatus('If an account with that email exists, a new reset code has been sent.');
        startCooldown(data.cooldownSeconds || 60);
      } catch (err) {
        showError(err.message || 'Unable to resend reset code.');
      }
    });
  }

  if (changeEmailBtn) {
    changeEmailBtn.addEventListener('click', async () => {
      clearAlerts();
      await fetch('/api/v1/auth/password-reset/change-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': getCsrfToken(),
        },
        body: JSON.stringify({ email: activeEmail }),
      }).catch(() => {});
      activeEmail = '';
      startCooldown(0);
      setStep('email');
    });
  }

  function updatePasswordStrength() {
    const pw = newPasswordInput ? String(newPasswordInput.value || '') : '';
    const cf = confirmPasswordInput ? String(confirmPasswordInput.value || '') : '';
    if (reqLength) reqLength.classList.toggle('is-met', pw.length >= 12);
    if (reqMatch) reqMatch.classList.toggle('is-met', pw.length >= 12 && pw === cf);
  }

  if (newPasswordInput) newPasswordInput.addEventListener('input', updatePasswordStrength);
  if (confirmPasswordInput) confirmPasswordInput.addEventListener('input', updatePasswordStrength);

  if (resetForm) {
    resetForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearAlerts();
      const newPassword = String((newPasswordInput && newPasswordInput.value) || '');
      const confirmPassword = String((confirmPasswordInput && confirmPasswordInput.value) || '');

      if (newPassword.length < 12) {
        showError('New password must be at least 12 characters long.');
        return;
      }
      if (newPassword !== confirmPassword) {
        showError('Passwords do not match.');
        return;
      }

      if (resetSubmitBtn) resetSubmitBtn.disabled = true;
      emitState('submitting');
      try {
        const response = await fetch('/api/v1/auth/password-reset/complete', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': getCsrfToken(),
          },
          body: JSON.stringify({ email: activeEmail, newPassword, confirmPassword }),
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          showError(
            (payload.error && payload.error.message) || 'Unable to reset password right now.'
          );
          return;
        }
        emitState('success');
        window.location.assign((payload.data && payload.data.redirectTo) || '/login?reset=1');
      } catch {
        showError('Network error while resetting password. Please try again.');
      } finally {
        if (resetSubmitBtn) resetSubmitBtn.disabled = false;
      }
    });
  }
})();
