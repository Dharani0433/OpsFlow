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

function formatExpirationLabel(expiresAt) {
  const date = expiresAt instanceof Date ? expiresAt : new Date(expiresAt);
  if (Number.isNaN(date.getTime())) {
    throw new EmailDeliveryError(
      EMAIL_ERROR_CODES.INVALID_INPUT,
      'Valid expiration timestamp is required',
      400
    );
  }
  return date.toUTCString();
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
 * Wraps email layout consistently with inline styling and safe escaping.
 */
function renderEmailHtmlShell({ title, bodyHtml }) {
  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head><meta charset="utf-8" /><title>' + escapeHtml(title) + '</title></head>',
    '<body style="font-family:Inter,Arial,sans-serif;background:#f8faff;color:#111827;padding:24px;margin:0;">',
    '<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;padding:32px;">',
    '<h2 style="margin:0 0 16px;font-size:20px;color:#0f172a;">' + escapeHtml(title) + '</h2>',
    bodyHtml,
    '<hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;" />',
    '<p style="font-size:12px;color:#6b7280;margin:0;">OpsFlow — Enterprise Project & Incident Management</p>',
    '</div>',
    '</body>',
    '</html>',
  ].join('');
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
  const sendTimeoutMs =
    Number.isFinite(dependencies.sendTimeoutMs) && dependencies.sendTimeoutMs > 0
      ? dependencies.sendTimeoutMs
      : SMTP_TIMEOUTS.sendTimeoutMs;
  const fromAddress = assertCleanHeaderValue(
    envConfig.EMAIL_FROM || 'OpsFlow <no-reply@opsflow.local>',
    'Sender email address'
  );

  async function dispatchEmail({ to, subject, text, html }) {
    const recipient = validateRecipientEmail(to);
    const cleanSubject = assertCleanHeaderValue(subject, 'Email subject');
    const { transporter, transportMode } = resolveTransporter(
      envConfig,
      dependencies.transporter,
      createTransportFn
    );

    let info;
    let timeoutTimer = null;
    try {
      const sendPromise = Promise.resolve().then(() =>
        transporter.sendMail({
          from: fromAddress,
          to: recipient,
          subject: cleanSubject,
          text,
          html,
        })
      );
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
  async function sendVerificationEmail({ to, verificationUrl, expiresAt, userName }) {
    const trustedUrl = validateTrustedAppUrl(verificationUrl, envConfig.FRONTEND_URL);
    const expiresLabel = formatExpirationLabel(expiresAt);
    const safeDisplayName =
      typeof userName === 'string' && userName.trim().length > 0
        ? userName.trim()
        : 'there';

    const subject = 'Verify your OpsFlow email address';
    const text = [
      `Hi ${safeDisplayName},`,
      '',
      'Please verify your OpsFlow email address by opening the link below:',
      trustedUrl,
      '',
      `This verification link expires on ${expiresLabel}.`,
      '',
      'If you did not create an OpsFlow account, you can safely ignore this email.',
    ].join('\n');

    const html = renderEmailHtmlShell({
      title: 'Verify your OpsFlow email',
      bodyHtml: [
        `<p style="margin:0 0 12px;">Hi ${escapeHtml(safeDisplayName)},</p>`,
        '<p style="margin:0 0 20px;">Click the button below to verify your email address and activate your OpsFlow account:</p>',
        `<p style="margin:0 0 20px;"><a href="${escapeHtml(trustedUrl)}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">Verify Email Address</a></p>`,
        `<p style="margin:0 0 12px;font-size:13px;color:#4b5563;">This verification link expires on <strong>${escapeHtml(expiresLabel)}</strong>.</p>`,
        '<p style="margin:0;font-size:12px;color:#6b7280;">If you did not create an OpsFlow account, you can safely ignore this email.</p>',
      ].join(''),
    });

    return dispatchEmail({ to, subject, text, html });
  }

  /**
   * Sends a password-reset email (AUTH-EMAIL-001 signature preserved for Developer B).
   */
  async function sendPasswordResetEmail({ to, resetUrl, expiresAt, userName }) {
    const trustedUrl = validateTrustedAppUrl(resetUrl, envConfig.FRONTEND_URL);
    const expiresLabel = formatExpirationLabel(expiresAt);
    const safeDisplayName =
      typeof userName === 'string' && userName.trim().length > 0
        ? userName.trim()
        : 'there';

    const subject = 'Reset your OpsFlow password';
    const text = [
      `Hi ${safeDisplayName},`,
      '',
      'We received a request to reset your OpsFlow password. Open the link below to choose a new password:',
      trustedUrl,
      '',
      `This password reset link expires on ${expiresLabel}.`,
      '',
      'If you did not request a password reset, you can safely ignore this email.',
    ].join('\n');

    const html = renderEmailHtmlShell({
      title: 'Reset your OpsFlow password',
      bodyHtml: [
        `<p style="margin:0 0 12px;">Hi ${escapeHtml(safeDisplayName)},</p>`,
        '<p style="margin:0 0 20px;">Click the button below to reset your OpsFlow password:</p>',
        `<p style="margin:0 0 20px;"><a href="${escapeHtml(trustedUrl)}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">Reset Password</a></p>`,
        `<p style="margin:0 0 12px;font-size:13px;color:#4b5563;">This reset link expires on <strong>${escapeHtml(expiresLabel)}</strong>.</p>`,
        '<p style="margin:0;font-size:12px;color:#6b7280;">If you did not request a password reset, you can safely ignore this email.</p>',
      ].join(''),
    });

    return dispatchEmail({ to, subject, text, html });
  }

  /**
   * Sends a workspace member invitation email (AUTH-EMAIL-001 signature for Developer B).
   */
  async function sendInvitationEmail({
    to,
    invitationUrl,
    expiresAt,
    organizationName,
    inviterName,
    role,
  }) {
    const trustedUrl = validateTrustedAppUrl(invitationUrl, envConfig.FRONTEND_URL);
    const expiresLabel = formatExpirationLabel(expiresAt);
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

    const subject = `You are invited to join ${safeOrg} on OpsFlow`;
    const text = [
      `Hello,`,
      '',
      `${safeInviter} has invited you to join ${safeOrg} on OpsFlow as ${safeRole}.`,
      'Accept the invitation using the link below:',
      trustedUrl,
      '',
      `This invitation expires on ${expiresLabel}.`,
    ].join('\n');

    const html = renderEmailHtmlShell({
      title: `Invitation to join ${safeOrg}`,
      bodyHtml: [
        `<p style="margin:0 0 12px;"><strong>${escapeHtml(safeInviter)}</strong> invited you to join <strong>${escapeHtml(safeOrg)}</strong> on OpsFlow as <strong>${escapeHtml(safeRole)}</strong>.</p>`,
        `<p style="margin:0 0 20px;"><a href="${escapeHtml(trustedUrl)}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">Accept Invitation</a></p>`,
        `<p style="margin:0 0 12px;font-size:13px;color:#4b5563;">This invitation expires on <strong>${escapeHtml(expiresLabel)}</strong>.</p>`,
        '<p style="margin:0;font-size:12px;color:#6b7280;">If you were not expecting this invitation, you can safely ignore this email.</p>',
      ].join(''),
    });

    return dispatchEmail({ to, subject, text, html });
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
