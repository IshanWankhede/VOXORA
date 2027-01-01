'use strict';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapLayout({ eyebrow, heading, bodyHtml, ctaLabel, ctaUrl, footerNote }) {
  const safeEyebrow = escapeHtml(eyebrow);
  const safeHeading = escapeHtml(heading);
  const safeFooter = escapeHtml(
    footerNote || 'VOXORA — Your documents. Your voice. Your intelligence.'
  );

  const ctaBlock =
    ctaLabel && ctaUrl
      ? `
      <tr>
        <td style="padding: 8px 0 24px 0;">
          <a href="${escapeHtml(ctaUrl)}"
             style="display: inline-block; background-color: #000000; color: #ffffff; text-decoration: none; font-family: 'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; font-size: 14px; font-weight: 600; padding: 14px 28px; border-radius: 999px; letter-spacing: 0.02em;">
            ${escapeHtml(ctaLabel)}
          </a>
        </td>
      </tr>
      <tr>
        <td style="padding: 0 0 24px 0; font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 11px; color: #666666; word-break: break-all;">
          If the button does not work, copy and paste this link:<br />
          <a href="${escapeHtml(ctaUrl)}" style="color: #111111;">${escapeHtml(ctaUrl)}</a>
        </td>
      </tr>`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeHeading} — VOXORA</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f4f5; color: #111111; font-family: 'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f4f4f5; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width: 560px; background-color: #ffffff; border: 1px solid #e4e4e7; border-radius: 16px; overflow: hidden;">
          <tr>
            <td style="background-color: #000000; color: #ffffff; padding: 24px 32px;">
              <span style="font-family: 'Mango Grotesque', 'Geist', Arial, sans-serif; font-size: 20px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase;">VOXORA</span>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; color: #666666; padding-bottom: 10px;">
                    ${safeEyebrow}
                  </td>
                </tr>
                <tr>
                  <td style="font-family: 'Mango Grotesque', 'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; font-size: 32px; line-height: 1.08; font-weight: 700; color: #000000; padding-bottom: 16px;">
                    ${safeHeading}
                  </td>
                </tr>
                <tr>
                  <td style="font-size: 15px; line-height: 1.6; color: #27272a; padding-bottom: 24px;">
                    ${bodyHtml}
                  </td>
                </tr>
                ${ctaBlock}
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding: 20px 32px; border-top: 1px solid #e4e4e7; background-color: #fafafa; font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 11px; color: #71717a;">
              ${safeFooter}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildOtpVerificationEmail({ otp, expiresMinutes = 5 }) {
  const safeOtp = escapeHtml(String(otp || ''));
  const subject = 'Your VOXORA verification code';
  const html = wrapLayout({
    eyebrow: 'Email Verification',
    heading: 'Verify your email.',
    bodyHtml: `Enter this 6-digit verification code on VOXORA to confirm your email address. This code expires in <strong>${Number(expiresMinutes)} minutes</strong>.<br /><br />
      <div style="margin: 20px 0; padding: 20px 24px; background-color: #09090b; color: #ffffff; border-radius: 12px; text-align: center; font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 32px; font-weight: 700; letter-spacing: 0.32em;">
        ${safeOtp}
      </div>
      <strong>Security notice:</strong> Never share this code with anyone. VOXORA will never ask for your verification code over phone or chat.`,
    footerNote: 'If you did not request this verification code, you can safely ignore this email.',
  });
  const text = [
    'VOXORA — Email Verification',
    '',
    `Your verification code: ${String(otp || '')}`,
    '',
    `This code expires in ${Number(expiresMinutes)} minutes.`,
    'Security notice: Never share this code with anyone.',
    '',
    'If you did not request this code, you can safely ignore this email.',
  ].join('\n');

  return { subject, html, text };
}

function buildVerificationEmail({ name, verifyUrl, expiresMinutes = 60 }) {
  const safeName = escapeHtml(name || 'there');
  const subject = 'Verify your VOXORA email address';
  const html = wrapLayout({
    eyebrow: 'Email Verification',
    heading: 'Confirm your email.',
    bodyHtml: `Hi ${safeName},<br /><br />Please verify your email address to activate voice sessions on your VOXORA account. This link expires in ${Number(expiresMinutes)} minutes and can only be used once.`,
    ctaLabel: 'Verify Email Address',
    ctaUrl: verifyUrl,
    footerNote: 'If you did not create a VOXORA account, you can safely ignore this email.',
  });
  const text = [
    'VOXORA — Email Verification',
    '',
    `Hi ${name || 'there'},`,
    '',
    'Please verify your email address to activate voice sessions on your VOXORA account.',
    `This link expires in ${Number(expiresMinutes)} minutes and can only be used once:`,
    verifyUrl,
    '',
    'If you did not create a VOXORA account, you can safely ignore this email.',
  ].join('\n');

  return { subject, html, text };
}

function buildPasswordResetOtpEmail({ otp, expiresMinutes = 5 }) {
  const safeOtp = escapeHtml(String(otp || ''));
  const subject = 'Your VOXORA password reset code';
  const html = wrapLayout({
    eyebrow: 'Password Reset',
    heading: 'Reset your password.',
    bodyHtml: `Enter this 6-digit verification code on VOXORA to reset your password. This code expires in <strong>${Number(expiresMinutes)} minutes</strong>.<br /><br />
      <div style="margin: 20px 0; padding: 20px 24px; background-color: #09090b; color: #ffffff; border-radius: 12px; text-align: center; font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 32px; font-weight: 700; letter-spacing: 0.32em;">
        ${safeOtp}
      </div>
      <strong>Security notice:</strong> Never share this code with anyone. If you did not request a password reset, you can safely ignore this email.`,
    footerNote: 'VOXORA Security — Your documents. Your voice. Your intelligence.',
  });
  const text = [
    'VOXORA — Password Reset',
    '',
    `Your password reset code: ${String(otp || '')}`,
    '',
    `This code expires in ${Number(expiresMinutes)} minutes.`,
    'Security notice: Never share this code with anyone.',
    '',
    'If you did not request a password reset, you can safely ignore this email.',
  ].join('\n');

  return { subject, html, text };
}

function buildPasswordResetEmail({ name, resetUrl, expiresMinutes = 30 }) {
  const safeName = escapeHtml(name || 'there');
  const subject = 'Reset your VOXORA password';
  const html = wrapLayout({
    eyebrow: 'Password Reset',
    heading: 'Reset your password.',
    bodyHtml: `Hi ${safeName},<br /><br />We received a request to reset the password for your VOXORA account. This link expires in ${Number(expiresMinutes)} minutes and can only be used once.`,
    ctaLabel: 'Reset Password',
    ctaUrl: resetUrl,
    footerNote: 'If you did not request a password reset, you can safely ignore this email.',
  });
  const text = [
    'VOXORA — Password Reset',
    '',
    `Hi ${name || 'there'},`,
    '',
    'We received a request to reset the password for your VOXORA account.',
    `This link expires in ${Number(expiresMinutes)} minutes and can only be used once:`,
    resetUrl,
    '',
    'If you did not request a password reset, you can safely ignore this email.',
  ].join('\n');

  return { subject, html, text };
}

function buildPasswordChangedEmail({ name }) {
  const safeName = escapeHtml(name || 'there');
  const subject = 'Your VOXORA password was changed';
  const html = wrapLayout({
    eyebrow: 'Security Notice',
    heading: 'Password updated.',
    bodyHtml: `Hi ${safeName},<br /><br />Your VOXORA account password was recently changed and all other active sessions were signed out. If you did not make this change, contact your administrator immediately.`,
    footerNote: 'VOXORA Security Notification — Your documents. Your voice. Your intelligence.',
  });
  const text = [
    'VOXORA — Security Notice',
    '',
    `Hi ${name || 'there'},`,
    '',
    'Your VOXORA account password was recently changed and all other active sessions were signed out.',
    'If you did not make this change, contact your administrator immediately.',
  ].join('\n');

  return { subject, html, text };
}

function buildWelcomeEmail({ name, dashboardUrl }) {
  const safeName = escapeHtml(name || 'there');
  const subject = 'Welcome to VOXORA';
  const html = wrapLayout({
    eyebrow: 'Account Verified',
    heading: 'Your documents are ready to speak.',
    bodyHtml: `Hi ${safeName},<br /><br />Your email address is verified. You can now upload PDF, DOCX, or TXT files and start real-time multilingual voice sessions in English, Hindi, Marathi, or Hinglish.`,
    ctaLabel: 'Open VOXORA',
    ctaUrl: dashboardUrl,
  });
  const text = [
    'VOXORA — Account Verified',
    '',
    `Hi ${name || 'there'},`,
    '',
    'Your email address is verified. Open VOXORA to upload documents and start voice sessions:',
    dashboardUrl,
  ].join('\n');

  return { subject, html, text };
}

module.exports = {
  buildOtpVerificationEmail,
  buildPasswordResetOtpEmail,
  buildVerificationEmail,
  buildPasswordResetEmail,
  buildPasswordChangedEmail,
  buildWelcomeEmail,
};
