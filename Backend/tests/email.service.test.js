import { jest } from '@jest/globals';
import {
  createEmailService,
  escapeHtml,
  validateTrustedAppUrl,
  buildTrustedAppUrl,
  EmailDeliveryError,
  EMAIL_ERROR_CODES,
  SMTP_TIMEOUTS,
} from '../src/services/email.service.js';

describe('OpsFlow Shared Email Service Unit Tests (AUTH-EMAIL-001)', () => {
  test('escapes user-controlled HTML characters cleanly to prevent XSS injection', () => {
    const dirty = `<script>alert("xss")</script> & 'Bob/Corp'`;
    const escaped = escapeHtml(dirty);

    expect(escaped).toBe(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;&#x2F;script&gt; &amp; &#39;Bob&#x2F;Corp&#39;'
    );
    expect(escaped).not.toContain('<script>');
  });

  test('validates trusted application URLs against configured FRONTEND_URL origin and rejects spoofing/protocols', () => {
    expect(
      validateTrustedAppUrl(
        'http://localhost:3000/verify-email?token=abc123',
        'http://localhost:3000'
      )
    ).toBe('http://localhost:3000/verify-email?token=abc123');

    const badUrls = [
      '',
      null,
      'javascript:alert(1)',
      'https://evil.example/verify-email?token=abc',
      'http://localhost:5000/verify-email?token=abc',
      'http://user:pass@localhost:3000/verify-email',
      'http://localhost:3000/verify-email\r\nBcc:evil@x.com',
    ];

    for (const bad of badUrls) {
      expect(() => validateTrustedAppUrl(bad, 'http://localhost:3000')).toThrow(
        EmailDeliveryError
      );
    }

    const built = buildTrustedAppUrl(
      '/verify-email',
      { token: 'a'.repeat(64) },
      'http://localhost:3000'
    );
    expect(built).toBe(`http://localhost:3000/verify-email?token=${'a'.repeat(64)}`);
  });

  test('sendVerificationEmail, sendPasswordResetEmail, and sendInvitationEmail escape HTML and generate text+html via injected transporter', async () => {
    const sentMessages = [];
    const mockTransporter = {
      sendMail: jest.fn(async (msg) => {
        sentMessages.push(msg);
        return { messageId: `<msg-${sentMessages.length}@opsflow.test>`, rejected: [] };
      }),
    };

    const emailService = createEmailService({
      transporter: mockTransporter,
      envConfig: {
        NODE_ENV: 'test',
        FRONTEND_URL: 'http://localhost:3000',
        EMAIL_FROM: 'OpsFlow <no-reply@opsflow.local>',
      },
    });

    const expiresAt = new Date('2026-12-10T12:00:00.000Z');

    const res1 = await emailService.sendVerificationEmail({
      to: 'alice@example.test',
      verificationUrl: 'http://localhost:3000/verify-email?token=tok1',
      expiresAt,
      userName: '<img src=x onerror=alert(1)>',
    });
    expect(res1).toEqual({
      delivered: true,
      messageId: '<msg-1@opsflow.test>',
      transportMode: 'injected',
    });
    expect(sentMessages[0].html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(sentMessages[0].html).not.toContain('<img');
    expect(sentMessages[0].text).toContain('http://localhost:3000/verify-email?token=tok1');

    const res2 = await emailService.sendPasswordResetEmail({
      to: 'bob@example.test',
      resetUrl: 'http://localhost:3000/reset-password?token=tok2',
      expiresAt,
      userName: 'Bob <b>Admin</b>',
    });
    expect(res2.delivered).toBe(true);
    expect(sentMessages[1].html).toContain('Bob &lt;b&gt;Admin&lt;&#x2F;b&gt;');
    expect(sentMessages[1].text).toContain('http://localhost:3000/reset-password?token=tok2');

    const res3 = await emailService.sendInvitationEmail({
      to: 'carol@example.test',
      invitationUrl: 'http://localhost:3000/accept-invitation?token=tok3',
      expiresAt,
      organizationName: 'Acme <Corp>',
      inviterName: 'Alice & Co',
      role: 'DEVELOPER',
    });
    expect(res3.delivered).toBe(true);
    expect(sentMessages[2].html).toContain('Acme &lt;Corp&gt;');
    expect(sentMessages[2].html).toContain('Alice &amp; Co');
    expect(sentMessages[2].text).toContain('http://localhost:3000/accept-invitation?token=tok3');
  });

  test('isolates test environment to jsonTransport with zero network I/O', async () => {
    const emailService = createEmailService({
      envConfig: {
        NODE_ENV: 'test',
        FRONTEND_URL: 'http://localhost:3000',
        EMAIL_FROM: 'OpsFlow Test <no-reply@opsflow.local>',
      },
    });

    const result = await emailService.sendVerificationEmail({
      to: 'isolated@example.test',
      verificationUrl: 'http://localhost:3000/verify-email?token=testtok',
      expiresAt: new Date(Date.now() + 86400000),
      userName: 'Isolated User',
    });

    expect(result.delivered).toBe(true);
    expect(result.transportMode).toBe('json-test');
    expect(typeof result.messageId).toBe('string');
  });

  test('fails closed in production when required SMTP config is missing and never pretends delivery succeeded', async () => {
    const prodEmailService = createEmailService({
      envConfig: {
        NODE_ENV: 'production',
        FRONTEND_URL: 'https://app.opsflow.example',
        EMAIL_FROM: 'OpsFlow <no-reply@opsflow.example>',
      },
    });

    await expect(
      prodEmailService.sendVerificationEmail({
        to: 'user@example.test',
        verificationUrl: 'https://app.opsflow.example/verify-email?token=abc',
        expiresAt: new Date(Date.now() + 86400000),
        userName: 'Prod User',
      })
    ).rejects.toMatchObject({
      name: 'EmailDeliveryError',
      code: EMAIL_ERROR_CODES.CONFIGURATION_MISSING,
      statusCode: 503,
    });
  });

  test('sanitizes SMTP transport errors and rejected recipients without leaking tokens, URLs, or passwords', async () => {
    const sensitiveTokenUrl =
      'http://localhost:3000/verify-email?token=secret-verification-token-xyz';

    const failingService = createEmailService({
      transporter: {
        sendMail: jest.fn().mockRejectedValue(
          new Error('SMTP 535 auth failed for user=smtpuser pass=SuperSmtpSecret url=' + sensitiveTokenUrl)
        ),
      },
      envConfig: {
        NODE_ENV: 'test',
        FRONTEND_URL: 'http://localhost:3000',
        EMAIL_FROM: 'OpsFlow <no-reply@opsflow.local>',
      },
    });

    let caught;
    try {
      await failingService.sendVerificationEmail({
        to: 'user@example.test',
        verificationUrl: sensitiveTokenUrl,
        expiresAt: new Date(Date.now() + 86400000),
        userName: 'Alice',
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(EmailDeliveryError);
    expect(caught.code).toBe(EMAIL_ERROR_CODES.DELIVERY_FAILED);
    expect(caught.message).not.toContain('SuperSmtpSecret');
    expect(caught.message).not.toContain('secret-verification-token-xyz');

    const rejectedService = createEmailService({
      transporter: {
        sendMail: jest.fn().mockResolvedValue({
          messageId: '<id@test>',
          rejected: ['bounced@example.test'],
        }),
      },
      envConfig: {
        NODE_ENV: 'test',
        FRONTEND_URL: 'http://localhost:3000',
        EMAIL_FROM: 'OpsFlow <no-reply@opsflow.local>',
      },
    });

    await expect(
      rejectedService.sendPasswordResetEmail({
        to: 'bounced@example.test',
        resetUrl: 'http://localhost:3000/reset-password?token=abc',
        expiresAt: new Date(Date.now() + 900000),
        userName: 'Alice',
      })
    ).rejects.toMatchObject({
      name: 'EmailDeliveryError',
      code: EMAIL_ERROR_CODES.DELIVERY_FAILED,
    });
  });

  test('configures bounded SMTP connection, greeting, and socket timeouts on Nodemailer transport', async () => {
    const capturedConfigs = [];
    const sendMailSpy = jest.fn().mockResolvedValue({ messageId: '<msg-smtp@opsflow.test>', rejected: [] });
    const createTransportSpy = jest.fn((opts) => {
      capturedConfigs.push(opts);
      return { sendMail: sendMailSpy };
    });

    const devEmailService = createEmailService({
      createTransportFn: createTransportSpy,
      envConfig: {
        NODE_ENV: 'development',
        FRONTEND_URL: 'http://localhost:3000',
        SMTP_HOST: 'localhost',
        SMTP_PORT: 1025,
        SMTP_SECURE: false,
        EMAIL_FROM: 'OpsFlow <no-reply@opsflow.local>',
      },
    });

    const result = await devEmailService.sendVerificationEmail({
      to: 'dev@opsflow.local',
      verificationUrl: 'http://localhost:3000/verify-email?token=tok-dev',
      expiresAt: new Date(Date.now() + 86400000),
      userName: 'Dev User',
    });

    expect(result.delivered).toBe(true);
    expect(result.transportMode).toBe('smtp');
    expect(capturedConfigs[0]).toMatchObject({
      host: 'localhost',
      port: 1025,
      secure: false,
      connectionTimeout: SMTP_TIMEOUTS.connectionTimeout,
      greetingTimeout: SMTP_TIMEOUTS.greetingTimeout,
      socketTimeout: SMTP_TIMEOUTS.socketTimeout,
    });
  });

  test('enforces bounded send timeout and emits sanitized SMTP diagnostics for hangs/refusals/auth errors', async () => {
    const hangingService = createEmailService({
      sendTimeoutMs: 25,
      transporter: {
        sendMail: jest.fn(() => new Promise(() => {})),
      },
      envConfig: {
        NODE_ENV: 'test',
        FRONTEND_URL: 'http://localhost:3000',
        EMAIL_FROM: 'OpsFlow <no-reply@opsflow.local>',
      },
    });

    await expect(
      hangingService.sendVerificationEmail({
        to: 'hang@example.test',
        verificationUrl: 'http://localhost:3000/verify-email?token=hangtok',
        expiresAt: new Date(Date.now() + 86400000),
        userName: 'Hang User',
      })
    ).rejects.toMatchObject({
      name: 'EmailDeliveryError',
      code: EMAIL_ERROR_CODES.DELIVERY_FAILED,
      diagnosticCode: 'SMTP_TIMEOUT',
      statusCode: 502,
    });

    const connRefusedErr = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:1025 password=secret'), {
      code: 'ECONNREFUSED',
    });
    const refusedService = createEmailService({
      transporter: { sendMail: jest.fn().mockRejectedValue(connRefusedErr) },
      envConfig: {
        NODE_ENV: 'test',
        FRONTEND_URL: 'http://localhost:3000',
        EMAIL_FROM: 'OpsFlow <no-reply@opsflow.local>',
      },
    });

    await expect(
      refusedService.sendVerificationEmail({
        to: 'refused@example.test',
        verificationUrl: 'http://localhost:3000/verify-email?token=refusedtok',
        expiresAt: new Date(Date.now() + 86400000),
        userName: 'Refused User',
      })
    ).rejects.toMatchObject({
      name: 'EmailDeliveryError',
      code: EMAIL_ERROR_CODES.DELIVERY_FAILED,
      diagnosticCode: 'SMTP_CONNECTION_REFUSED',
    });
  });

  test('absorbs late sendMail rejections after timeout, closes transport, and rejects empty accepted lists', async () => {
    const unhandled = [];
    const onUnhandled = (reason) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);

    const closeSpy = jest.fn();
    let triggerLateReject;
    try {
      const hangingLateRejectService = createEmailService({
        sendTimeoutMs: 15,
        transporter: {
          sendMail: jest.fn(
            () =>
              new Promise((_resolve, reject) => {
                triggerLateReject = reject;
              })
          ),
          close: closeSpy,
        },
        envConfig: {
          NODE_ENV: 'test',
          FRONTEND_URL: 'http://localhost:3000',
          EMAIL_FROM: 'OpsFlow <no-reply@opsflow.local>',
        },
      });

      await expect(
        hangingLateRejectService.sendVerificationEmail({
          to: 'late@example.test',
          verificationUrl: 'http://localhost:3000/verify-email?token=latetok',
          expiresAt: new Date(Date.now() + 86400000),
          userName: 'Late Reject',
        })
      ).rejects.toMatchObject({
        code: EMAIL_ERROR_CODES.DELIVERY_FAILED,
        diagnosticCode: 'SMTP_TIMEOUT',
      });

      expect(closeSpy).toHaveBeenCalledTimes(1);

      // Fire late rejection after Promise.race has settled and yield macrotask turn
      triggerLateReject(new Error('Late socket write after timeout pass=secret'));
      await new Promise((resolve) => setTimeout(resolve, 25));
      expect(unhandled).toHaveLength(0);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }

    const emptyAcceptedService = createEmailService({
      transporter: {
        sendMail: jest.fn().mockResolvedValue({
          messageId: '<msg-empty@opsflow.test>',
          accepted: [],
          rejected: [],
        }),
      },
      envConfig: {
        NODE_ENV: 'test',
        FRONTEND_URL: 'http://localhost:3000',
        EMAIL_FROM: 'OpsFlow <no-reply@opsflow.local>',
      },
    });

    await expect(
      emptyAcceptedService.sendInvitationEmail({
        to: 'nobody@example.test',
        invitationUrl: 'http://localhost:3000/accept-invitation?token=tok',
        expiresAt: new Date(Date.now() + 86400000),
        organizationName: 'Northstar',
        inviterName: 'Olivia',
        role: 'DEVELOPER',
      })
    ).rejects.toMatchObject({
      code: EMAIL_ERROR_CODES.DELIVERY_FAILED,
    });

    const throwingCloseService = createEmailService({
      sendTimeoutMs: 15,
      transporter: {
        sendMail: jest.fn(() => new Promise(() => {})),
        close: jest.fn(() => {
          throw new Error('close failure raw=secret-socket-info');
        }),
      },
      envConfig: {
        NODE_ENV: 'test',
        FRONTEND_URL: 'http://localhost:3000',
        EMAIL_FROM: 'OpsFlow <no-reply@opsflow.local>',
      },
    });

    const caughtTimeout = await throwingCloseService
      .sendVerificationEmail({
        to: 'closerr@example.test',
        verificationUrl: 'http://localhost:3000/verify-email?token=closertok',
        expiresAt: new Date(Date.now() + 86400000),
        userName: 'Close Error',
      })
      .catch((err) => err);

    expect(caughtTimeout).toBeInstanceOf(EmailDeliveryError);
    expect(caughtTimeout.code).toBe(EMAIL_ERROR_CODES.DELIVERY_FAILED);
    expect(caughtTimeout.diagnosticCode).toBe('SMTP_TIMEOUT');
    expect(caughtTimeout.message).toMatch(/indeterminate/i);
    expect(caughtTimeout.message).not.toContain('secret-socket-info');
  });
});
