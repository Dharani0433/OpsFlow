import {
  EMAIL_MAX_LENGTH,
  RESET_TOKEN_MIN_LENGTH,
  RESET_TOKEN_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
  forgotPasswordSchema,
  resetPasswordSchema,
  validateForgotPasswordRequest,
  validateResetPasswordRequest,
} from '../src/validators/passwordRecovery.validator.js';

const VALID_TOKEN = 'AbCdEf0123456789_xyz-UVW9876543210abcdef';
const EXPECTED_INVALID_TOKEN_MESSAGE =
  'This password reset link is invalid or has expired. Please request a new one.';

describe('Password Recovery API Request Validators (Milestone B7.2)', () => {
  describe('1. forgotPasswordSchema & validateForgotPasswordRequest()', () => {
    test('accepts a valid email and normalizes surrounding whitespace and casing', () => {
      const result = forgotPasswordSchema.safeParse({
        email: '  Alice.Developer+OpsFlow@Example.COM  ',
      });

      expect(result.success).toBe(true);
      expect(result.data).toEqual({
        email: 'alice.developer+opsflow@example.com',
      });
    });

    test('accepts an email at the exact 254-character maximum (post-trim)', () => {
      // 64 + 1 + 185 + 4 = 254 characters
      const local = 'a'.repeat(64);
      const domain = `${'b'.repeat(185)}.com`;
      const exactEmail = `  ${local}@${domain}  `;
      expect(exactEmail.trim().length).toBe(EMAIL_MAX_LENGTH);

      const result = validateForgotPasswordRequest({ email: exactEmail });
      expect(result.success).toBe(true);
      expect(result.data.email).toBe(`${local}@${domain}`);
    });

    test('rejects emails exceeding 254 characters', () => {
      const tooLongEmail = `${'a'.repeat(249)}@b.com`; // 255 chars
      expect(tooLongEmail.length).toBe(EMAIL_MAX_LENGTH + 1);

      const result = validateForgotPasswordRequest({ email: tooLongEmail });
      expect(result.success).toBe(false);
      expect(result.fieldErrors.email).toBeDefined();
    });

    test('rejects missing, non-string, and empty/whitespace-only email inputs', () => {
      const invalidPayloads = [
        undefined,
        null,
        [],
        'user@example.com',
        {},
        { email: undefined },
        { email: null },
        { email: 12345 },
        { email: true },
        { email: ['user@example.com'] },
        { email: '' },
        { email: '   \t\n  ' },
      ];

      for (const payload of invalidPayloads) {
        const result = validateForgotPasswordRequest(payload);
        expect(result.success).toBe(false);
      }
    });

    test('rejects malformed email syntax', () => {
      const malformedEmails = [
        'plainaddress',
        '@missing-local.org',
        'missing-domain@',
        'user@.com',
        'user@domain',
        'user name@example.com',
        'user@domain..com',
      ];

      for (const email of malformedEmails) {
        const result = validateForgotPasswordRequest({ email });
        expect(result.success).toBe(false);
        expect(result.message).toBe('Please provide a valid email address');
      }
    });

    test('rejects unexpected extra fields without echoing field names and without exposing account existence', () => {
      const secretPropName = 'secretInternalAdminFlag';
      const rejectedExtra = validateForgotPasswordRequest({
        email: 'nonexistent.user@example.com',
        [secretPropName]: 'unexpected',
      });
      expect(rejectedExtra.success).toBe(false);
      expect(rejectedExtra.message).toBe('Unexpected field in request');
      expect(rejectedExtra.fieldErrors._root).toEqual(['Unexpected field in request']);
      expect(rejectedExtra.message).not.toContain(secretPropName);
      expect(JSON.stringify(rejectedExtra.fieldErrors)).not.toContain(secretPropName);

      const invalid = validateForgotPasswordRequest({ email: 'bad' });
      expect(invalid.message).not.toMatch(/account|exists|found|registered/i);
    });

    test('rejects non-object payloads (null, undefined, arrays, strings, numbers)', () => {
      const nonObjectPayloads = [null, undefined, [], ['user@example.com'], 'user@example.com', 12345];

      for (const payload of nonObjectPayloads) {
        const result = validateForgotPasswordRequest(payload);
        expect(result.success).toBe(false);
        expect(result.fieldErrors._root).toBeDefined();
      }
    });
  });

  describe('2. resetPasswordSchema & validateResetPasswordRequest()', () => {
    test('accepts a valid token and valid 8-char and 128-char passwords without confirmPassword', () => {
      const minPass = 'A'.repeat(PASSWORD_MIN_LENGTH);
      const maxPass = 'B'.repeat(PASSWORD_MAX_LENGTH);

      const minRes = validateResetPasswordRequest({
        token: VALID_TOKEN,
        newPassword: minPass,
      });
      expect(minRes.success).toBe(true);
      expect(minRes.data).toEqual({
        token: VALID_TOKEN,
        newPassword: minPass,
      });

      const maxRes = validateResetPasswordRequest({
        token: VALID_TOKEN,
        newPassword: maxPass,
      });
      expect(maxRes.success).toBe(true);
      expect(maxRes.data.newPassword).toBe(maxPass);
    });

    test('accepts tokens at min (16) and max (256) length boundaries and 64-char hex tokens', () => {
      const minToken = 'a'.repeat(RESET_TOKEN_MIN_LENGTH);
      const maxToken = 'Z'.repeat(RESET_TOKEN_MAX_LENGTH);
      const hexToken = 'a1b2c3d4'.repeat(8);

      for (const token of [minToken, maxToken, hexToken]) {
        const res = validateResetPasswordRequest({
          token,
          newPassword: 'correct horse battery staple',
        });
        expect(res.success).toBe(true);
      }
    });

    test('rejects missing, non-string, empty, and too-short tokens with generic message', () => {
      const invalidTokens = [
        undefined,
        null,
        1234567890123456,
        {},
        '',
        '   ',
        'short',
        'a'.repeat(RESET_TOKEN_MIN_LENGTH - 1),
      ];

      for (const token of invalidTokens) {
        const res = validateResetPasswordRequest({
          token,
          newPassword: 'valid-password-123',
        });
        expect(res.success).toBe(false);
        expect(res.message).toBe(EXPECTED_INVALID_TOKEN_MESSAGE);
      }
    });

    test('rejects tokens exceeding maximum length (256 chars)', () => {
      const oversizedToken = 'a'.repeat(RESET_TOKEN_MAX_LENGTH + 1);
      const res = validateResetPasswordRequest({
        token: oversizedToken,
        newPassword: 'valid-password-123',
      });

      expect(res.success).toBe(false);
      expect(res.message).toBe(EXPECTED_INVALID_TOKEN_MESSAGE);
      expect(res.fieldErrors.token).toEqual([EXPECTED_INVALID_TOKEN_MESSAGE]);
    });

    test('rejects malformed tokens with non-URL-safe characters or whitespace (no silent trimming)', () => {
      const malformedTokens = [
        ` ${VALID_TOKEN}`,
        `${VALID_TOKEN} `,
        'token with spaces 12345',
        'token+with/plus=padding',
        'token$with!special@chars',
        'token\nnewline12345678',
        'unicode-tokén-12345678',
      ];

      for (const token of malformedTokens) {
        const res = validateResetPasswordRequest({
          token,
          newPassword: 'valid-password-123',
        });
        expect(res.success).toBe(false);
        expect(res.message).toBe(EXPECTED_INVALID_TOKEN_MESSAGE);
      }
    });

    test('rejects passwords below 8 characters and above 128 characters', () => {
      const missing = validateResetPasswordRequest({ token: VALID_TOKEN });
      expect(missing.success).toBe(false);

      const empty = validateResetPasswordRequest({ token: VALID_TOKEN, newPassword: '' });
      expect(empty.success).toBe(false);
      expect(empty.message).toBe('New password is required');

      const tooShort = validateResetPasswordRequest({
        token: VALID_TOKEN,
        newPassword: '1234567', // 7 chars
      });
      expect(tooShort.success).toBe(false);
      expect(tooShort.message).toBe('New password must be at least 8 characters');

      const tooLong = validateResetPasswordRequest({
        token: VALID_TOKEN,
        newPassword: 'X'.repeat(PASSWORD_MAX_LENGTH + 1), // 129 chars
      });
      expect(tooLong.success).toBe(false);
      expect(tooLong.message).toBe('New password cannot exceed 128 characters');
    });

    test('preserves internal, leading, and trailing password whitespace and casing verbatim', () => {
      const spacedPassphrase = '  Correct Horse Battery Staple  ';
      const mixedCasePass = '  MixedCase PassPhrase 99\t ';

      for (const pwd of [spacedPassphrase, mixedCasePass]) {
        const parsed = resetPasswordSchema.safeParse({
          token: VALID_TOKEN,
          newPassword: pwd,
        });

        expect(parsed.success).toBe(true);
        expect(parsed.data.newPassword).toBe(pwd);
        expect(parsed.data.newPassword.length).toBe(pwd.length);
      }

      // 7-char password padded with spaces IS 9 chars and must remain 9 chars (not trimmed below 8)
      const edgeSpaced = ' abcdefg ';
      const edgeRes = resetPasswordSchema.safeParse({
        token: VALID_TOKEN,
        newPassword: edgeSpaced,
      });
      expect(edgeRes.success).toBe(true);
      expect(edgeRes.data.newPassword).toBe(edgeSpaced);
    });

    test('accepts Unicode passwords without normalization (preserves NFC/NFD and emoji verbatim)', () => {
      const unicodePass = '🛡️OpsFlow-Üñîçødé-日本語';
      const nfdPass = 'cafe\u0301-passphrase';

      for (const pwd of [unicodePass, nfdPass]) {
        const res = validateResetPasswordRequest({
          token: VALID_TOKEN,
          newPassword: pwd,
        });
        expect(res.success).toBe(true);
        expect(res.data.newPassword).toBe(pwd);
      }
    });

    test('rejects passwords containing unpaired Unicode surrogates', () => {
      const unpairedHigh = 'validPrefix\uD800Suffix';
      const unpairedLow = 'validPrefix\uDC00Suffix';
      const trailingHigh = 'validPrefix123\uDBFF';

      for (const badUnicode of [unpairedHigh, unpairedLow, trailingHigh]) {
        const res = validateResetPasswordRequest({
          token: VALID_TOKEN,
          newPassword: badUnicode,
        });
        expect(res.success).toBe(false);
        expect(res.fieldErrors.newPassword).toContain(
          'New password contains malformed Unicode sequences'
        );
      }
    });

    test('handles optional confirmPassword consistently and rejects mismatch', () => {
      // Exact match succeeds (including whitespace)
      const matched = validateResetPasswordRequest({
        token: VALID_TOKEN,
        newPassword: '  my secret pass  ',
        confirmPassword: '  my secret pass  ',
      });
      expect(matched.success).toBe(true);
      expect(matched.data.newPassword).toBe('  my secret pass  ');

      // Mismatch due to whitespace trimming difference fails
      const spaceMismatch = validateResetPasswordRequest({
        token: VALID_TOKEN,
        newPassword: '  my secret pass  ',
        confirmPassword: 'my secret pass',
      });
      expect(spaceMismatch.success).toBe(false);
      expect(spaceMismatch.fieldErrors.confirmPassword).toEqual(['Passwords do not match']);

      // Different string or empty string fails
      const mismatch = validateResetPasswordRequest({
        token: VALID_TOKEN,
        newPassword: 'password-one',
        confirmPassword: 'password-two',
      });
      expect(mismatch.success).toBe(false);
      expect(mismatch.message).toBe('Passwords do not match');

      const emptyConfirm = validateResetPasswordRequest({
        token: VALID_TOKEN,
        newPassword: 'password-one',
        confirmPassword: '',
      });
      expect(emptyConfirm.success).toBe(false);
      expect(emptyConfirm.fieldErrors.confirmPassword).toEqual(['Passwords do not match']);

      // Non-string confirmPassword when supplied fails
      const nonStringConfirm = validateResetPasswordRequest({
        token: VALID_TOKEN,
        newPassword: 'password-one',
        confirmPassword: 12345678,
      });
      expect(nonStringConfirm.success).toBe(false);

      // confirmPassword exceeding 128 characters fails
      const oversizedConfirm = validateResetPasswordRequest({
        token: VALID_TOKEN,
        newPassword: 'password-one',
        confirmPassword: 'C'.repeat(PASSWORD_MAX_LENGTH + 1),
      });
      expect(oversizedConfirm.success).toBe(false);
      expect(oversizedConfirm.fieldErrors.confirmPassword).toContain(
        `Password confirmation cannot exceed ${PASSWORD_MAX_LENGTH} characters`
      );
    });

    test('rejects unexpected extra fields on reset-password payload without echoing field names', () => {
      const secretPropName = 'isAdminPrivilegeEscalation';
      const res = validateResetPasswordRequest({
        token: VALID_TOKEN,
        newPassword: 'valid-password-123',
        [secretPropName]: true,
      });
      expect(res.success).toBe(false);
      expect(res.message).toBe('Unexpected field in request');
      expect(res.fieldErrors._root).toEqual(['Unexpected field in request']);
      expect(res.message).not.toContain(secretPropName);
      expect(JSON.stringify(res.fieldErrors)).not.toContain(secretPropName);
    });

    test('rejects non-object payloads (null, undefined, arrays, strings, numbers)', () => {
      const nonObjectPayloads = [null, undefined, [], [VALID_TOKEN], 'reset-payload', 98765];

      for (const payload of nonObjectPayloads) {
        const res = validateResetPasswordRequest(payload);
        expect(res.success).toBe(false);
        expect(res.fieldErrors._root).toBeDefined();
      }
    });
  });
});
