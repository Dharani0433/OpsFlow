import { jest } from '@jest/globals';
import {
  createEmailService,
  escapeHtml,
  validateTrustedAppUrl,
  buildTrustedAppUrl,
  EmailDeliveryError,
  EMAIL_ERROR_CODES,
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
});
