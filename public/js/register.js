'use strict';

(function initRegisterFlow() {
  const panel = document.querySelector('.auth-panel');
  const headingEl = document.getElementById('register-heading');
  const subtitleEl = document.getElementById('register-subtitle');
  const errorEl = document.getElementById('register-error');
  const statusEl = document.getElementById('register-status');
  const csrfInput = document.getElementById('register-csrf');

  const otpRequestForm = document.getElementById('otp-request-form');
  const otpEmailInput = document.getElementById('otp-email');
  const otpSendBtn = document.getElementById('otp-send-btn');

  const otpVerifyForm = document.getElementById('otp-verify-form');
  const otpBoxes = Array.from(document.querySelectorAll('.otp-box'));
  const otpVerifyBtn = document.getElementById('otp-verify-btn');
  const otpResendBtn = document.getElementById('otp-resend-btn');
  const otpCountdownEl = document.getElementById('otp-countdown');
  const otpChangeEmailBtn = document.getElementById('otp-change-email-btn');

  const registerForm = document.getElementById('register-form');
  const registerEmailInput = document.getElementById('register-email');
  const verifiedEmailLabel = document.getElementById('verified-email-label');
  const registerChangeEmailBtn = document.getElementById('register-change-email-btn');
  const submitBtn = document.getElementById('register-submit');
  const passwordInput = document.getElementById('register-password');
  const confirmInput = document.getElementById('register-confirm');
  const reqLength = document.getElementById('req-length');
  const reqMatch = document.getElementById('req-match');

  if (!panel || !registerForm || !errorEl || !submitBtn) {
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
    if (statusEl) {
      statusEl.hidden = true;
    }
  }

  function showError(message) {
    if (statusEl) {
      statusEl.hidden = true;
    }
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
    if (otpRequestForm) otpRequestForm.hidden = step !== 'email';
    if (otpVerifyForm) otpVerifyForm.hidden = step !== 'otp';
    registerForm.hidden = step !== 'details';

    if (step === 'email') {
      if (headingEl) headingEl.textContent = 'Sign Up Account';
      if (subtitleEl) {
        subtitleEl.textContent = 'Verify your email with a 6-digit code to create your VOXORA account.';
      }
      if (otpEmailInput) otpEmailInput.focus();
    } else if (step === 'otp') {
      if (headingEl) headingEl.textContent = 'Check your inbox';
      if (subtitleEl) {
        subtitleEl.textContent = `We've sent a verification code to ${maskedEmail || activeEmail}.`;
      }
      otpBoxes.forEach((b) => {
        b.value = '';
      });
      if (otpBoxes[0]) otpBoxes[0].focus();
    } else if (step === 'details') {
      if (headingEl) headingEl.textContent = 'Complete Registration';
      if (subtitleEl) {
        subtitleEl.textContent = 'Your email is verified. Set your name and password to continue.';
      }
      if (registerEmailInput && activeEmail) {
        registerEmailInput.value = activeEmail;
      }
      if (verifiedEmailLabel && activeEmail) {
        verifiedEmailLabel.textContent = activeEmail;
      }
      const nameInput = document.getElementById('register-name');
      if (nameInput) nameInput.focus();
    }
  }

  function startCooldown(seconds) {
    if (cooldownTimer) {
      window.clearInterval(cooldownTimer);
      cooldownTimer = null;
    }
    cooldownRemaining = Math.max(0, Number(seconds) || 0);
    function renderCooldown() {
      if (!otpResendBtn || !otpCountdownEl) {
        return;
      }
      if (cooldownRemaining > 0) {
        otpResendBtn.disabled = true;
        otpCountdownEl.textContent = `Resend in ${cooldownRemaining}s`;
      } else {
        otpResendBtn.disabled = false;
        otpCountdownEl.textContent = '';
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

  // Password visibility toggles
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

  // 6-digit OTP box navigation & paste handling
  otpBoxes.forEach((box, idx) => {
    box.addEventListener('input', (e) => {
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
      if (e.inputType === 'insertFromPaste') {
        box.select();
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

  async function requestOtp(email) {
    const response = await fetch('/api/v1/auth/otp/request', {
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
        (payload.error && payload.error.message) || 'Unable to send verification code.'
      );
    }
    return payload.data || {};
  }

  if (otpRequestForm) {
    otpRequestForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearAlerts();
      const email = String((otpEmailInput && otpEmailInput.value) || '').trim();
      if (!email || !email.includes('@')) {
        showError('Please enter a valid email address.');
        return;
      }
      if (otpSendBtn) otpSendBtn.disabled = true;
      emitState('submitting');
      try {
        const data = await requestOtp(email);
        activeEmail = email;
        setStep('otp', data.maskedEmail || email);
        startCooldown(data.cooldownSeconds || 60);
        emitState('focus');
      } catch (err) {
        showError(err.message || 'Unable to send verification code.');
      } finally {
        if (otpSendBtn) otpSendBtn.disabled = false;
      }
    });
  }

  if (otpVerifyForm) {
    otpVerifyForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearAlerts();
      const otp = otpBoxes.map((b) => String(b.value || '').trim()).join('');
      if (!/^\d{6}$/.test(otp)) {
        showError('Please enter the complete 6-digit verification code.');
        return;
      }
      if (otpVerifyBtn) otpVerifyBtn.disabled = true;
      emitState('submitting');
      try {
        const response = await fetch('/api/v1/auth/otp/verify', {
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
            (payload.error && payload.error.message) || 'Invalid or expired verification code.'
          );
          return;
        }
        activeEmail = (payload.data && payload.data.email) || activeEmail;
        setStep('details');
        showStatus('Email verified. Complete your account details below.');
        emitState('focus');
      } catch {
        showError('Network error while verifying code. Please try again.');
      } finally {
        if (otpVerifyBtn) otpVerifyBtn.disabled = false;
      }
    });
  }

  if (otpResendBtn) {
    otpResendBtn.addEventListener('click', async () => {
      if (!activeEmail) {
        return;
      }
      clearAlerts();
      otpResendBtn.disabled = true;
      try {
        const data = await requestOtp(activeEmail);
        showStatus('A new 6-digit verification code has been sent.');
        startCooldown(data.cooldownSeconds || 60);
      } catch (err) {
        showError(err.message || 'Unable to resend verification code.');
      }
    });
  }

  async function handleChangeEmail() {
    clearAlerts();
    await fetch('/api/v1/auth/otp/change-email', {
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
  }

  if (otpChangeEmailBtn) {
    otpChangeEmailBtn.addEventListener('click', () => {
      handleChangeEmail().catch(() => {});
    });
  }
  if (registerChangeEmailBtn) {
    registerChangeEmailBtn.addEventListener('click', () => {
      handleChangeEmail().catch(() => {});
    });
  }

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

  if (passwordInput) passwordInput.addEventListener('input', updateRequirements);
  if (confirmInput) confirmInput.addEventListener('input', updateRequirements);

  registerForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearAlerts();

    const name = String(registerForm.elements.name.value || '').trim();
    const email = activeEmail || String(registerForm.elements.email.value || '').trim();
    const password = String(registerForm.elements.password.value || '');
    const confirmPassword = String(registerForm.elements.confirmPassword.value || '');
    const acceptTerms = Boolean(
      registerForm.elements.acceptTerms && registerForm.elements.acceptTerms.checked
    );
    const csrfToken = getCsrfToken();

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
