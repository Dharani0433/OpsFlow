import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

/**
 * ============================================================================
 * OpsFlow Shared Transactional Email Delivery Service (AUTH-EMAIL-001)
 * ============================================================================
 *
 * Reusable SMTP delivery and HTML/text email templating for:
 * - Email verification (`sendVerificationEmail`)
 * - Password reset (`sendPasswordResetEmail`)
 * - Workspace invitations (`sendInvitationEmail`)
 *
 * Security invariants:
 * - Never execute SMTP network I/O inside a database transaction.
 * - Never log authentication tokens, token-bearing URLs, SMTP passwords, or bodies.
 * - Escape all user-controlled fields before HTML interpolation.
 * - Validate trusted application URLs strictly against `FRONTEND_URL` origin.
 * - Isolate automated tests (`NODE_ENV=test`) onto Nodemailer `jsonTransport`.
 * - Fail closed in production when required SMTP settings are missing.
 */

export const EMAIL_ERROR_CODES = Object.freeze({
  INVALID_INPUT: 'EMAIL_INVALID_INPUT',
  INVALID_URL: 'EMAIL_INVALID_URL',
  CONFIGURATION_MISSING: 'EMAIL_CONFIGURATION_MISSING',
  DELIVERY_FAILED: 'EMAIL_DELIVERY_FAILED',
});

export const SMTP_TIMEOUTS = Object.freeze({
  connectionTimeout: 5000,
  greetingTimeout: 5000,
  socketTimeout: 10000,
  sendTimeoutMs: 15000,
});

const EMAIL_SIMPLE_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Sanitized error class for email validation and SMTP delivery failures.
 * Never embeds tokens, URLs, credentials, or raw SMTP stack traces.
 */
export class EmailDeliveryError extends Error {
  /**
   * @param {string} code - One of EMAIL_ERROR_CODES
   * @param {string} message - Safe diagnostic message
   * @param {number} [statusCode=502]
   * @param {string | null} [diagnosticCode=null]
   */
  constructor(code, message, statusCode = 502, diagnosticCode = null) {
    super(message);
    this.name = 'EmailDeliveryError';
    this.code = code;
    this.statusCode = statusCode;
    this.diagnosticCode = diagnosticCode;
  }
}

function classifyEmailTransportFailure(err) {
  const rawCode = typeof err?.code === 'string' ? err.code.toUpperCase() : '';
  const rawMsg = typeof err?.message === 'string' ? err.message.toLowerCase() : '';

  if (
    rawCode === 'ETIMEDOUT' ||
    rawCode === 'ESOCKETTIMEDOUT' ||
    rawMsg.includes('timed out') ||
    rawMsg.includes('timeout')
  ) {
    return {
      diagnosticCode: 'SMTP_TIMEOUT',
      // A local timeout rejects awaiting confirmation; the peer SMTP server may still accept an in-flight command.
      message:
        'Transactional email delivery timed out before confirmation; delivery status is indeterminate',
    };
  }
  if (rawCode === 'ECONNREFUSED' || rawMsg.includes('econnrefused')) {
    return {
      diagnosticCode: 'SMTP_CONNECTION_REFUSED',
      message: 'Mail server connection was refused during transactional email delivery',
    };
  }
  if (rawCode === 'ENOTFOUND' || rawCode === 'EAI_AGAIN') {
    return {
      diagnosticCode: 'SMTP_HOST_UNREACHABLE',
      message: 'Mail server host could not be resolved during transactional email delivery',
    };
  }
  if (rawCode === 'EAUTH' || Number(err?.responseCode) === 535) {
    return {
      diagnosticCode: 'SMTP_AUTH_FAILED',
      message: 'Mail server rejected SMTP authentication credentials',
    };
  }
  return {
    diagnosticCode: 'SMTP_TRANSPORT_ERROR',
    message: 'Unable to deliver transactional email',
  };
}

/**
 * Escapes HTML special characters to neutralize XSS / HTML injection in emails.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
  const str = typeof value === 'string' ? value : value == null ? '' : String(value);
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/\//g, '&#x2F;');
}

function assertCleanHeaderValue(value, fieldName) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new EmailDeliveryError(
      EMAIL_ERROR_CODES.INVALID_INPUT,
      `${fieldName} must be a non-empty string`,
      400
    );
  }
  if (/[\r\n\0]/.test(value)) {
    throw new EmailDeliveryError(
      EMAIL_ERROR_CODES.INVALID_INPUT,
      `${fieldName} contains invalid control characters`,
      400
    );
  }
  return value.trim();
}

function validateRecipientEmail(to) {
  const cleaned = assertCleanHeaderValue(to, 'Recipient email');
  if (cleaned.length > 254 || !EMAIL_SIMPLE_REGEX.test(cleaned)) {
    throw new EmailDeliveryError(
      EMAIL_ERROR_CODES.INVALID_INPUT,
      'Invalid recipient email address',
      400
    );
  }
  return cleaned;
}

/**
 * Validates that a link belongs strictly to OpsFlow's configured frontend origin
 * (`FRONTEND_URL`) using HTTP/HTTPS without embedded credentials or control chars.
 *
 * @param {string} urlString
 * @param {string} [allowedOrigin]
 * @returns {string} Normalized trusted URL string
 */
export function validateTrustedAppUrl(urlString, allowedOrigin = env.FRONTEND_URL) {
  if (typeof urlString !== 'string' || urlString.trim().length === 0) {
    throw new EmailDeliveryError(
      EMAIL_ERROR_CODES.INVALID_URL,
      'Application link URL is required',
      400
    );
  }

  if (/[\s\r\n\0]/.test(urlString)) {
    throw new EmailDeliveryError(
      EMAIL_ERROR_CODES.INVALID_URL,
      'Application link URL contains invalid characters',
      400
    );
  }

  let expectedOrigin;
  try {
    expectedOrigin = new URL(allowedOrigin).origin;
  } catch (_err) {
    throw new EmailDeliveryError(
      EMAIL_ERROR_CODES.CONFIGURATION_MISSING,
      'Invalid configured frontend URL origin',
      500
    );
  }

  let parsed;
  try {
    parsed = new URL(urlString);
  } catch (_err) {
    throw new EmailDeliveryError(
      EMAIL_ERROR_CODES.INVALID_URL,
      'Application link URL is malformed',
      400
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new EmailDeliveryError(
      EMAIL_ERROR_CODES.INVALID_URL,
      'Application link URL must use HTTP or HTTPS',
      400
    );
  }

  if (parsed.username !== '' || parsed.password !== '') {
    throw new EmailDeliveryError(
      EMAIL_ERROR_CODES.INVALID_URL,
      'Application link URL cannot contain embedded credentials',
      400
    );
  }

  if (parsed.origin !== expectedOrigin) {
    throw new EmailDeliveryError(
      EMAIL_ERROR_CODES.INVALID_URL,
      'Application link URL origin does not match configured frontend origin',
      400
    );
  }

  return parsed.toString();
}

/**
 * Constructs a trusted frontend URL from the configured `FRONTEND_URL` origin
 * (never from untrusted request `Host` headers).
 *
 * @param {string} pathname - Relative path starting with `/`
 * @param {Record<string, string>} [queryParams]
 * @param {string} [baseOrigin]
 * @returns {string}
 */
export function buildTrustedAppUrl(
  pathname,
  queryParams = {},
  baseOrigin = env.FRONTEND_URL
) {
  if (typeof pathname !== 'string' || !pathname.startsWith('/') || pathname.startsWith('//')) {
    throw new EmailDeliveryError(
      EMAIL_ERROR_CODES.INVALID_URL,
      'Application path must be a relative route starting with /',
      400
    );
  }

  const base = new URL(baseOrigin);
  const url = new URL(pathname, base.origin);

  if (url.origin !== base.origin) {
    throw new EmailDeliveryError(
      EMAIL_ERROR_CODES.INVALID_URL,
      'Constructed application URL violated configured origin boundary',
      400
    );
  }

  if (queryParams && typeof queryParams === 'object') {
    for (const [key, val] of Object.entries(queryParams)) {
      if (val !== undefined && val !== null) {
        url.searchParams.set(key, String(val));
      }
    }
  }

  return validateTrustedAppUrl(url.toString(), base.origin);
}

function formatUtcTimestamp(date) {
  return `${date.toISOString().replace('T', ' ').slice(0, 19)} UTC`;
}

function formatIstTimestamp(date) {
  return `${new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(date)} IST`;
}

function formatIstSubjectTimestamp(date) {
  return `${new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date)} IST`;
}

function parseTimestamp(value, label, fallbackDate = null) {
  if (value === undefined || value === null) {
    if (fallbackDate instanceof Date && !Number.isNaN(fallbackDate.getTime())) {
      return fallbackDate;
    }
    throw new EmailDeliveryError(
      EMAIL_ERROR_CODES.INVALID_INPUT,
      `Valid ${label} timestamp is required`,
      400
    );
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new EmailDeliveryError(
      EMAIL_ERROR_CODES.INVALID_INPUT,
      `Valid ${label} timestamp is required`,
      400
    );
  }
  return date;
}

function formatTimestampPair(value, label, fallbackDate = null) {
  const date = parseTimestamp(value, label, fallbackDate);
  const ist = formatIstTimestamp(date);
  const utc = formatUtcTimestamp(date);
  return {
    date,
    ist,
    utc,
    istShort: formatIstSubjectTimestamp(date),
    display: `${ist} (${utc})`,
  };
}

function normalizeRequestRef(requestRef) {
  if (typeof requestRef === 'string' && /^[A-Za-z0-9_-]{4,24}$/.test(requestRef.trim())) {
    return requestRef.trim().toUpperCase();
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function resolveTransporter(envConfig, injectedTransporter, createTransportFn = nodemailer.createTransport) {
  if (injectedTransporter) {
    if (typeof injectedTransporter.sendMail !== 'function') {
      throw new EmailDeliveryError(
        EMAIL_ERROR_CODES.CONFIGURATION_MISSING,
        'Injected mail transporter must implement sendMail',
        500
      );
    }
    return { transporter: injectedTransporter, transportMode: 'injected' };
  }

  if (envConfig.NODE_ENV === 'test') {
    return {
      transporter: createTransportFn({ jsonTransport: true }),
      transportMode: 'json-test',
    };
  }

  if (envConfig.NODE_ENV === 'production') {
    if (
      !envConfig.SMTP_HOST ||
      !envConfig.SMTP_PORT ||
      !envConfig.SMTP_USER ||
      !envConfig.SMTP_PASS ||
      !envConfig.EMAIL_FROM
    ) {
      throw new EmailDeliveryError(
        EMAIL_ERROR_CODES.CONFIGURATION_MISSING,
        'SMTP configuration is incomplete for production email delivery',
        503
      );
    }
  } else if (!envConfig.SMTP_HOST || !envConfig.SMTP_PORT) {
    throw new EmailDeliveryError(
      EMAIL_ERROR_CODES.CONFIGURATION_MISSING,
      'SMTP_HOST and SMTP_PORT must be configured for email delivery',
      503
    );
  }

  const transportOptions = {
    host: envConfig.SMTP_HOST,
    port: envConfig.SMTP_PORT,
    secure: Boolean(envConfig.SMTP_SECURE),
    connectionTimeout: SMTP_TIMEOUTS.connectionTimeout,
    greetingTimeout: SMTP_TIMEOUTS.greetingTimeout,
    socketTimeout: SMTP_TIMEOUTS.socketTimeout,
  };

  if (envConfig.SMTP_USER && envConfig.SMTP_PASS) {
    transportOptions.auth = {
      user: envConfig.SMTP_USER,
      pass: envConfig.SMTP_PASS,
    };
  }

  return {
    transporter: createTransportFn(transportOptions),
    transportMode: 'smtp',
  };
}

/**
 * Wraps email layout consistently with inline styling, preheader preview, and safe escaping.
 */
function renderEmailHtmlShell({ category, title, preheader, bodyHtml, refId }) {
  const safePreheader = preheader
    ? `<span style="display:none!important;visibility:hidden;mso-hide:all;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">${escapeHtml(preheader)}</span>`
    : '';
  const safeCategory = category
    ? `<p style="margin:0 0 8px;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#2563eb;">${escapeHtml(category)}</p>`
    : '';
  const footerRef = refId ? ` · Ref ${escapeHtml(refId)}` : '';

  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>' +
      escapeHtml(title) +
      '</title></head>',
    '<body style="font-family:Inter,Arial,sans-serif;background:#f8faff;color:#111827;padding:24px;margin:0;">',
    safePreheader,
    '<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;padding:32px;">',
    safeCategory,
    '<h2 style="margin:0 0 16px;font-size:20px;line-height:1.35;color:#0f172a;">' +
      escapeHtml(title) +
      '</h2>',
    bodyHtml,
    '<hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;" />',
    `<p style="font-size:12px;color:#6b7280;margin:0;">OpsFlow — Enterprise Project &amp; Incident Management${footerRef}</p>`,
    '</div>',
    '</body>',
    '</html>',
  ].join('');
}

function renderContextTableHtml(rows) {
  const validRows = rows.filter((r) => r && r.label && r.value);
  if (validRows.length === 0) return '';
  const body = validRows
    .map(
      ({ label, value }) =>
        `<tr><td style="padding:5px 0;font-size:13px;line-height:1.45;color:#4b5563;vertical-align:top;width:118px;"><strong>${escapeHtml(label)}:</strong></td><td style="padding:5px 0;font-size:13px;line-height:1.45;color:#111827;word-break:break-word;">${escapeHtml(value)}</td></tr>`
    )
    .join('');

  return `<table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 20px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;"><tr><td style="padding:12px 16px;"><table role="presentation" style="width:100%;border-collapse:collapse;">${body}</table></td></tr></table>`;
}

/**
 * Factory creating the reusable OpsFlow transactional email service.
 *
 * @param {Object} [dependencies]
 * @param {Object} [dependencies.transporter] - Nodemailer-compatible transporter with `sendMail`
 * @param {Object} [dependencies.envConfig] - Environment config override for isolated testing
 * @returns {{
 *   sendVerificationEmail: Function,
 *   sendPasswordResetEmail: Function,
 *   sendInvitationEmail: Function
 * }}
 */
export function createEmailService(dependencies = {}) {
  const envConfig = dependencies.envConfig || env;
  const createTransportFn = dependencies.createTransportFn || nodemailer.createTransport;
  const nowFn = dependencies.nowFn || (() => new Date());
  const sendTimeoutMs =
    Number.isFinite(dependencies.sendTimeoutMs) && dependencies.sendTimeoutMs > 0
      ? dependencies.sendTimeoutMs
      : SMTP_TIMEOUTS.sendTimeoutMs;
  const fromAddress = assertCleanHeaderValue(
    envConfig.EMAIL_FROM || 'OpsFlow <no-reply@opsflow.local>',
    'Sender email address'
  );
  const replyToAddress = assertCleanHeaderValue(
    envConfig.EMAIL_REPLY_TO || fromAddress,
    'Reply-To email address'
  );

  async function dispatchEmail({ to, subject, text, html, entityRefId }) {
    const recipient = validateRecipientEmail(to);
    const cleanSubject = assertCleanHeaderValue(subject, 'Email subject');
    const cleanEntityRef = entityRefId
      ? assertCleanHeaderValue(entityRefId, 'Entity reference ID')
      : null;
    const { transporter, transportMode } = resolveTransporter(
      envConfig,
      dependencies.transporter,
      createTransportFn
    );

    let info;
    let timeoutTimer = null;
    try {
      const mailOptions = {
        from: fromAddress,
        replyTo: replyToAddress,
        to: recipient,
        subject: cleanSubject,
        text,
        html,
        ...(cleanEntityRef ? { headers: { 'X-Entity-Ref-ID': cleanEntityRef } } : {}),
      };
      const sendPromise = Promise.resolve().then(() => transporter.sendMail(mailOptions));
      // Prevent UnhandledPromiseRejection if the underlying transport rejects after timeout wins the race
      sendPromise.catch(() => {});

      const timeoutPromise = new Promise((_, reject) => {
        timeoutTimer = setTimeout(() => {
          try {
            if (typeof transporter?.close === 'function') {
              transporter.close();
            }
          } catch (_closeErr) {
            // Ignore close failure on timed-out transport
          }
          const timeoutErr = new Error('SMTP delivery timed out');
          timeoutErr.code = 'ETIMEDOUT';
          reject(timeoutErr);
        }, sendTimeoutMs);
        if (typeof timeoutTimer.unref === 'function') {
          timeoutTimer.unref();
        }
      });

      info = await Promise.race([sendPromise, timeoutPromise]);
    } catch (err) {
      const safeDiag = classifyEmailTransportFailure(err);
      throw new EmailDeliveryError(
        EMAIL_ERROR_CODES.DELIVERY_FAILED,
        safeDiag.message,
        502,
        safeDiag.diagnosticCode
      );
    } finally {
      if (timeoutTimer) {
        clearTimeout(timeoutTimer);
      }
      if (transportMode !== 'injected' && typeof transporter?.close === 'function') {
        try {
          transporter.close();
        } catch (_closeErr) {
          // Ignore transport cleanup failure
        }
      }
    }

    if (
      !info ||
      (Array.isArray(info.rejected) && info.rejected.length > 0) ||
      (Array.isArray(info.accepted) && info.accepted.length === 0) ||
      !info.messageId
    ) {
      throw new EmailDeliveryError(
        EMAIL_ERROR_CODES.DELIVERY_FAILED,
        'Email server rejected recipient or failed to acknowledge delivery',
        502
      );
    }

    return {
      delivered: true,
      messageId: String(info.messageId),
      transportMode,
    };
  }

  /**
   * Sends an account email-verification message.
   */
  async function sendVerificationEmail({
    to,
    verificationUrl,
    expiresAt,
    userName,
    organizationName,
    issuedAt,
    requestRef,
  }) {
    const recipient = validateRecipientEmail(to);
    const trustedUrl = validateTrustedAppUrl(verificationUrl, envConfig.FRONTEND_URL);
    const requested = formatTimestampPair(issuedAt, 'request', nowFn());
    const expires = formatTimestampPair(expiresAt, 'expiration');
    const refId = normalizeRequestRef(requestRef);
    const safeDisplayName =
      typeof userName === 'string' && userName.trim().length > 0
        ? userName.trim()
        : 'there';
    const safeOrg =
      typeof organizationName === 'string' && organizationName.trim().length > 0
        ? organizationName.trim()
        : null;

    const subject = `Verify your OpsFlow email — ${requested.istShort} [${refId}]`;
    const contextRows = [
      { label: 'Account', value: recipient },
      ...(safeOrg ? [{ label: 'Workspace', value: safeOrg }] : []),
      { label: 'Requested', value: requested.display },
      { label: 'Expires', value: expires.display },
      { label: 'Reference', value: refId },
    ];

    const text = [
      `Hi ${safeDisplayName},`,
      '',
      'Please verify your email address to activate your OpsFlow account.',
      '',
      `Account: ${recipient}`,
      ...(safeOrg ? [`Workspace: ${safeOrg}`] : []),
      `Requested: ${requested.display}`,
      `Expires: ${expires.display}`,
      `Reference: ${refId}`,
      '',
      'Open the verification link below:',
      trustedUrl,
      '',
      'Important: If you requested multiple verification emails, only the newest link remains valid. Prior verification links are invalidated immediately.',
      '',
      'If you did not create an OpsFlow account or request this verification, you can safely ignore this email.',
    ].join('\n');

    const html = renderEmailHtmlShell({
      category: 'Account Verification',
      title: 'Verify your OpsFlow email',
      preheader: `Action required: verify your OpsFlow email address (Ref ${refId}).`,
      refId,
      bodyHtml: [
        `<p style="margin:0 0 12px;line-height:1.5;">Hi ${escapeHtml(safeDisplayName)},</p>`,
        '<p style="margin:0 0 16px;line-height:1.5;">Click the button below to verify your email address and activate your OpsFlow access:</p>',
        renderContextTableHtml(contextRows),
        `<p style="margin:0 0 16px;"><a href="${escapeHtml(trustedUrl)}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">Verify Email Address</a></p>`,
        `<p style="margin:0 0 16px;font-size:12px;line-height:1.5;color:#4b5563;word-break:break-all;">Or open this link directly: <a href="${escapeHtml(trustedUrl)}" style="color:#2563eb;">${escapeHtml(trustedUrl)}</a></p>`,
        '<div style="margin:0 0 14px;padding:10px 12px;background:#fffbeb;border:1px solid #fde68a;border-radius:6px;font-size:12px;line-height:1.5;color:#92400e;"><strong>Important:</strong> If you requested multiple verification emails, only this latest link works. Previous verification links are invalidated immediately.</div>',
        '<p style="margin:0;font-size:12px;line-height:1.5;color:#6b7280;">If you did not create an OpsFlow account or expect this request, you can safely ignore this email.</p>',
      ].join(''),
    });

    return dispatchEmail({
      to: recipient,
      subject,
      text,
      html,
      entityRefId: `opsflow-verify-${refId.toLowerCase()}`,
    });
  }

  /**
   * Sends a password-reset email (AUTH-EMAIL-001 signature preserved).
   */
  async function sendPasswordResetEmail({
    to,
    resetUrl,
    expiresAt,
    userName,
    issuedAt,
    requestRef,
  }) {
    const recipient = validateRecipientEmail(to);
    const trustedUrl = validateTrustedAppUrl(resetUrl, envConfig.FRONTEND_URL);
    const requested = formatTimestampPair(issuedAt, 'request', nowFn());
    const expires = formatTimestampPair(expiresAt, 'expiration');
    const refId = normalizeRequestRef(requestRef);
    const safeDisplayName =
      typeof userName === 'string' && userName.trim().length > 0
        ? userName.trim()
        : 'there';

    const subject = `Reset your OpsFlow password — ${requested.istShort} [${refId}]`;
    const contextRows = [
      { label: 'Account', value: recipient },
      { label: 'Requested', value: requested.display },
      { label: 'Expires', value: expires.display },
      { label: 'Reference', value: refId },
    ];

    const text = [
      `Hi ${safeDisplayName},`,
      '',
      'We received a request to reset the password for your OpsFlow account.',
      '',
      `Account: ${recipient}`,
      `Requested: ${requested.display}`,
      `Expires: ${expires.display}`,
      `Reference: ${refId}`,
      '',
      'Open the link below to choose a new password:',
      trustedUrl,
      '',
      'Important: Only the newest password reset link sent to your account remains valid (older reset links are invalidated immediately). Completing a reset signs out all active sessions.',
      '',
      'If you did not request a password reset, you can safely ignore this email—your existing password and sessions will not change unless this link is used.',
    ].join('\n');

    const html = renderEmailHtmlShell({
      category: 'Password Recovery',
      title: 'Reset your OpsFlow password',
      preheader: `Password reset requested for your OpsFlow account (Ref ${refId}).`,
      refId,
      bodyHtml: [
        `<p style="margin:0 0 12px;line-height:1.5;">Hi ${escapeHtml(safeDisplayName)},</p>`,
        '<p style="margin:0 0 16px;line-height:1.5;">We received a request to reset your OpsFlow password. Click the button below to choose a new password:</p>',
        renderContextTableHtml(contextRows),
        `<p style="margin:0 0 16px;"><a href="${escapeHtml(trustedUrl)}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">Reset Password</a></p>`,
        `<p style="margin:0 0 16px;font-size:12px;line-height:1.5;color:#4b5563;word-break:break-all;">Or open this link directly: <a href="${escapeHtml(trustedUrl)}" style="color:#2563eb;">${escapeHtml(trustedUrl)}</a></p>`,
        '<div style="margin:0 0 14px;padding:10px 12px;background:#fffbeb;border:1px solid #fde68a;border-radius:6px;font-size:12px;line-height:1.5;color:#92400e;"><strong>Important:</strong> Only the newest reset link remains valid; any prior reset links are invalidated immediately, and completing this reset signs out all existing sessions.</div>',
        '<p style="margin:0;font-size:12px;line-height:1.5;color:#6b7280;">If you did not request a password reset, you can safely ignore this email. No changes will be made without opening this link.</p>',
      ].join(''),
    });

    return dispatchEmail({
      to: recipient,
      subject,
      text,
      html,
      entityRefId: `opsflow-reset-${refId.toLowerCase()}`,
    });
  }

  /**
   * Sends a workspace member invitation email (AUTH-EMAIL-001 signature preserved).
   */
  async function sendInvitationEmail({
    to,
    invitationUrl,
    expiresAt,
    organizationName,
    inviterName,
    role,
    issuedAt,
    requestRef,
  }) {
    const recipient = validateRecipientEmail(to);
    const trustedUrl = validateTrustedAppUrl(invitationUrl, envConfig.FRONTEND_URL);
    const requested = formatTimestampPair(issuedAt, 'request', nowFn());
    const expires = formatTimestampPair(expiresAt, 'expiration');
    const refId = normalizeRequestRef(requestRef);
    const safeOrg =
      typeof organizationName === 'string' && organizationName.trim().length > 0
        ? organizationName.trim()
        : 'an OpsFlow workspace';
    const safeInviter =
      typeof inviterName === 'string' && inviterName.trim().length > 0
        ? inviterName.trim()
        : 'A team administrator';
    const safeRole =
      typeof role === 'string' && role.trim().length > 0 ? role.trim() : 'Member';

    const subject = `OpsFlow workspace invitation — ${requested.istShort} [${refId}]`;
    const contextRows = [
      { label: 'Invited Account', value: recipient },
      { label: 'Workspace', value: safeOrg },
      { label: 'Assigned Role', value: safeRole },
      { label: 'Invited By', value: safeInviter },
      { label: 'Issued', value: requested.display },
      { label: 'Expires', value: expires.display },
      { label: 'Reference', value: refId },
    ];

    const text = [
      'Hello,',
      '',
      `${safeInviter} has invited you to join ${safeOrg} on OpsFlow as ${safeRole}.`,
      '',
      `Invited Account: ${recipient}`,
      `Workspace: ${safeOrg}`,
      `Assigned Role: ${safeRole}`,
      `Invited By: ${safeInviter}`,
      `Issued: ${requested.display}`,
      `Expires: ${expires.display}`,
      `Reference: ${refId}`,
      '',
      'Accept this invitation using the link below:',
      trustedUrl,
      '',
      'Note: If a workspace administrator revokes or reissues an invitation, only the active replacement invitation works.',
      '',
      'If you were not expecting this invitation, you can safely ignore this email.',
    ].join('\n');

    const html = renderEmailHtmlShell({
      category: 'Workspace Invitation',
      title: `Invitation to join ${safeOrg}`,
      preheader: `You have been invited to join a workspace on OpsFlow (Ref ${refId}).`,
      refId,
      bodyHtml: [
        `<p style="margin:0 0 16px;line-height:1.5;"><strong>${escapeHtml(safeInviter)}</strong> invited you to join <strong>${escapeHtml(safeOrg)}</strong> on OpsFlow as <strong>${escapeHtml(safeRole)}</strong>.</p>`,
        renderContextTableHtml(contextRows),
        `<p style="margin:0 0 16px;"><a href="${escapeHtml(trustedUrl)}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">Accept Invitation</a></p>`,
        `<p style="margin:0 0 16px;font-size:12px;line-height:1.5;color:#4b5563;word-break:break-all;">Or open this link directly: <a href="${escapeHtml(trustedUrl)}" style="color:#2563eb;">${escapeHtml(trustedUrl)}</a></p>`,
        '<div style="margin:0 0 14px;padding:10px 12px;background:#fffbeb;border:1px solid #fde68a;border-radius:6px;font-size:12px;line-height:1.5;color:#92400e;"><strong>Note:</strong> If a workspace administrator revokes or reissues an invitation, only the active replacement invitation link remains valid.</div>',
        '<p style="margin:0;font-size:12px;line-height:1.5;color:#6b7280;">If you were not expecting this workspace invitation or believe it was sent in error, you can safely ignore this email without joining.</p>',
      ].join(''),
    });

    return dispatchEmail({
      to: recipient,
      subject,
      text,
      html,
      entityRefId: `opsflow-invite-${refId.toLowerCase()}`,
    });
  }

  return {
    sendVerificationEmail,
    sendPasswordResetEmail,
    sendInvitationEmail,
  };
}

const defaultEmailService = createEmailService();

export const {
  sendVerificationEmail,
  sendPasswordResetEmail,
  sendInvitationEmail,
} = defaultEmailService;
