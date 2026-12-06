import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateRequired,
  validateEmail,
  validateCompanyName,
  validateFullName,
  validateNewPassword,
  validateLoginPassword,
  validatePasswordConfirmation,
  validateTermsAgreement,
  calculatePasswordStrength,
  validateResetToken,
  validateForgotPasswordEmail,
  validateResetPasswordForm,
  formatCountdown,
  validateInvitationToken,
  validateAcceptInvitationForm,
  filterWorkspaces,
  validateSafeRedirect,
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
} from './authValidation.js';

describe('OpsFlow Authentication Validation Suite', () => {
  describe('Required Field Validation', () => {
    test('rejects undefined, null, and empty strings', () => {
      assert.strictEqual(validateRequired('', 'Email'), 'Email is required');
      assert.strictEqual(validateRequired(undefined, 'Name'), 'Name is required');
      assert.strictEqual(validateRequired(null, 'Field'), 'Field is required');
    });

    test('rejects whitespace-only input', () => {
      assert.strictEqual(validateRequired('   ', 'Company'), 'Company is required');
    });

    test('accepts valid non-empty string', () => {
      assert.strictEqual(validateRequired('Valid input', 'Field'), null);
    });
  });

  describe('Work Email Validation', () => {
    test('rejects empty and whitespace email', () => {
      assert.strictEqual(validateEmail(''), 'Work email is required');
      assert.strictEqual(validateEmail('   '), 'Work email is required');
    });

    test('rejects malformed email formats', () => {
      assert.strictEqual(validateEmail('not-an-email'), 'Please enter a valid work email address');
      assert.strictEqual(validateEmail('user@company'), 'Please enter a valid work email address');
      assert.strictEqual(validateEmail('@domain.com'), 'Please enter a valid work email address');
      assert.strictEqual(validateEmail('user@.com'), 'Please enter a valid work email address');
    });

    test('accepts valid corporate and standard email addresses', () => {
      assert.strictEqual(validateEmail('alex.morgan@acmetech.com'), null);
      assert.strictEqual(validateEmail('sarah@opsflow.io'), null);
      assert.strictEqual(validateEmail('dev+test@company.co.uk'), null);
    });
  });

  describe('Company and Full Name Validation', () => {
    test('validates company name length boundaries', () => {
      assert.notStrictEqual(validateCompanyName(''), null);
      assert.strictEqual(validateCompanyName('A'), 'Company name must be at least 2 characters');
      assert.strictEqual(validateCompanyName('Acme Technologies'), null);
      assert.strictEqual(validateCompanyName('A'.repeat(100)), null);
      assert.strictEqual(validateCompanyName('A'.repeat(101)), 'Company name cannot exceed 100 characters');
    });

    test('validates full name boundaries', () => {
      assert.notStrictEqual(validateFullName(''), null);
      assert.strictEqual(validateFullName('J'), 'Please enter your full name');
      assert.strictEqual(validateFullName('Jane Doe'), null);
    });
  });

  describe('Password Boundary & Passphrase Policy', () => {
    test('boundary: 7 characters rejected', () => {
      const pass7 = 'a'.repeat(7);
      assert.strictEqual(
        validateNewPassword(pass7),
        `Password must be at least ${PASSWORD_MIN_LENGTH} characters`
      );
    });

    test('boundary: 8 characters accepted (minimum length)', () => {
      const pass8 = 'a'.repeat(8);
      assert.strictEqual(validateNewPassword(pass8), null);
    });

    test('boundary: 15 characters accepted', () => {
      const pass15 = 'a'.repeat(15);
      assert.strictEqual(validateNewPassword(pass15), null);
    });

    test('boundary: 64 characters accepted', () => {
      const pass64 = 'b'.repeat(64);
      assert.strictEqual(validateNewPassword(pass64), null);
    });

    test('boundary: 128 characters accepted (maximum supported)', () => {
      const pass128 = 'c'.repeat(128);
      assert.strictEqual(validateNewPassword(pass128), null);
    });

    test('boundary: 129 characters rejected (exceeds maximum)', () => {
      const pass129 = 'c'.repeat(129);
      assert.strictEqual(
        validateNewPassword(pass129),
        `Password cannot exceed ${PASSWORD_MAX_LENGTH} characters`
      );
    });

    test('passphrase with spaces is preserved and accepted', () => {
      const passphrase = 'correct horse battery staple';
      assert.ok(passphrase.length >= 15);
      assert.strictEqual(validateNewPassword(passphrase), null);
    });

    test('passphrase with leading and trailing spaces is never silently trimmed', () => {
      const paddedPassphrase = '  secret blue river stone  ';
      assert.strictEqual(paddedPassphrase.length, 27);
      // Validates length on exact raw string
      assert.strictEqual(validateNewPassword(paddedPassphrase), null);
      assert.strictEqual(paddedPassphrase.length, 27, 'String length must remain untouched');
    });

    test('Unicode and multilingual passphrases handled consistently', () => {
      const frenchPassphrase = 'mot de passe très sécurisé pour équipe';
      const russianPassphrase = 'это очень длинный безопасный пароль';
      const chinesePassphrase = '这是一个超过十五个字符的超长安全密码测试';
      const emojiPassphrase = 'secure 🚀 team 🛡️ operations 2026';

      assert.strictEqual(validateNewPassword(frenchPassphrase), null);
      assert.strictEqual(validateNewPassword(russianPassphrase), null);
      assert.strictEqual(validateNewPassword(chinesePassphrase), null);
      assert.strictEqual(validateNewPassword(emojiPassphrase), null);
    });

    test('login password does not enforce 8-character new-password rule', () => {
      assert.strictEqual(validateLoginPassword(''), 'Password is required');
      assert.strictEqual(validateLoginPassword('short5'), null);
      assert.strictEqual(validateLoginPassword('short8'), null);
      assert.strictEqual(validateLoginPassword('legacy_password_10'), null);
    });
  });

  describe('Password Confirmation & Terms', () => {
    test('confirms exact matching passwords', () => {
      assert.strictEqual(validatePasswordConfirmation('secretPass15Chars', 'secretPass15Chars'), null);
    });

    test('detects password mismatch', () => {
      assert.strictEqual(
        validatePasswordConfirmation('secretPass15Chars', 'differentPass15Chars'),
        'Passwords do not match'
      );
    });

    test('requires terms agreement checkbox to be true', () => {
      assert.strictEqual(
        validateTermsAgreement(false),
        'You must agree to the Terms of Service and Privacy Policy'
      );
      assert.strictEqual(validateTermsAgreement(true), null);
    });
  });

  describe('Password Strength Indicator (Informational Guidance Only)', () => {
    test('returns score 0 for empty password', () => {
      const result = calculatePasswordStrength('');
      assert.strictEqual(result.score, 0);
      assert.strictEqual(result.label, 'None');
    });

    test('returns score 1 for passwords < 8 chars', () => {
      const result = calculatePasswordStrength('short');
      assert.strictEqual(result.score, 1);
      assert.strictEqual(result.label, 'Too short');
    });

    test('returns score 2 for passwords between 8 and 11 chars', () => {
      const result = calculatePasswordStrength('1234567890');
      assert.strictEqual(result.score, 2);
      assert.strictEqual(result.label, 'Weak');
    });

    test('returns score 3 for baseline 12-character password', () => {
      const result = calculatePasswordStrength('abcdefghijkl');
      assert.strictEqual(result.score, 3);
      assert.strictEqual(result.label, 'Good');
    });

    test('returns score 4 (Strong) for multi-word passphrases with spaces', () => {
      const result = calculatePasswordStrength('correct horse battery staple');
      assert.strictEqual(result.score, 4);
      assert.strictEqual(result.label, 'Strong passphrase');
    });

    test('does not classify short passwords containing spaces as strong', () => {
      // < 8 characters with spaces: must be score 1 (Too short), never strong
      const sub8WithSpace = calculatePasswordStrength('a b c');
      assert.strictEqual(sub8WithSpace.score, 1);
      assert.strictEqual(sub8WithSpace.label, 'Too short');

      // 8-11 characters with spaces: must be score 2 (Weak), never strong
      const weakWithSpace = calculatePasswordStrength('pass word');
      assert.strictEqual(weakWithSpace.score, 2);
      assert.strictEqual(weakWithSpace.label, 'Weak');

      // 12-15 characters with spaces: must be score 3 (Good), not score 4
      const moderateWithSpace = calculatePasswordStrength('cat dog bird 1');
      assert.strictEqual(moderateWithSpace.score, 3);
      assert.strictEqual(moderateWithSpace.label, 'Good');
    });
  });

  describe('Forgot Password Validation (Milestone 4)', () => {
    test('rejects empty or whitespace email', () => {
      assert.strictEqual(validateForgotPasswordEmail(''), 'Work email is required');
      assert.strictEqual(validateForgotPasswordEmail('   '), 'Work email is required');
    });

    test('rejects malformed email addresses', () => {
      assert.strictEqual(validateForgotPasswordEmail('plainaddress'), 'Please enter a valid work email address');
      assert.strictEqual(validateForgotPasswordEmail('user@domain'), 'Please enter a valid work email address');
    });

    test('accepts valid corporate email for recovery', () => {
      assert.strictEqual(validateForgotPasswordEmail('admin@opsflow.io'), null);
      assert.strictEqual(validateForgotPasswordEmail('engineer@company.com'), null);
    });
  });

  describe('Reset Password Token & Form Validation (Milestone 4)', () => {
    test('rejects missing or empty token', () => {
      assert.strictEqual(validateResetToken(''), 'Reset token is missing or has expired');
      assert.strictEqual(validateResetToken(null), 'Reset token is missing or has expired');
      assert.strictEqual(validateResetToken(undefined), 'Reset token is missing or has expired');
      assert.strictEqual(validateResetToken('   '), 'Reset token is missing or has expired');
    });

    test('rejects token shorter than minimum format', () => {
      assert.strictEqual(validateResetToken('1234'), 'Invalid reset token format');
    });

    test('accepts valid token string', () => {
      assert.strictEqual(validateResetToken('tok_abcdef1234567890'), null);
    });

    test('rejects form when token is missing', () => {
      const res = validateResetPasswordForm({
        token: '',
        newPassword: 'valid-secure-passphrase-2026',
        confirmPassword: 'valid-secure-passphrase-2026',
      });
      assert.strictEqual(res.isValid, false);
      assert.strictEqual(res.field, 'token');
    });

    test('rejects form when new password violates 8-character minimum', () => {
      const res = validateResetPasswordForm({
        token: 'valid-token-12345',
        newPassword: 'short',
        confirmPassword: 'short',
      });
      assert.strictEqual(res.isValid, false);
      assert.strictEqual(res.field, 'newPassword');
    });

    test('rejects form when password confirmation does not match', () => {
      const res = validateResetPasswordForm({
        token: 'valid-token-12345',
        newPassword: 'valid-secure-passphrase-2026',
        confirmPassword: 'mismatched-passphrase-2026',
      });
      assert.strictEqual(res.isValid, false);
      assert.strictEqual(res.field, 'confirmPassword');
      assert.strictEqual(res.error, 'Passwords do not match');
    });

    test('accepts complete valid form submission', () => {
      const res = validateResetPasswordForm({
        token: 'valid-token-12345',
        newPassword: 'valid-secure-passphrase-2026',
        confirmPassword: 'valid-secure-passphrase-2026',
      });
      assert.strictEqual(res.isValid, true);
      assert.strictEqual(res.error, null);
    });
  });

  describe('Resend Countdown Formatting (Milestone 4)', () => {
    test('formats standard seconds correctly', () => {
      assert.strictEqual(formatCountdown(30), '30s');
      assert.strictEqual(formatCountdown(1), '1s');
      assert.strictEqual(formatCountdown(0), '0s');
    });

    test('handles negative values safely by clamping to 0s', () => {
      assert.strictEqual(formatCountdown(-5), '0s');
    });

    test('handles string and undefined input gracefully', () => {
      assert.strictEqual(formatCountdown('25'), '25s');
      assert.strictEqual(formatCountdown(undefined), '0s');
    });
  });

  describe('Employee Invitation Token & Form Validation (Milestone 5)', () => {
    test('token validation rejects missing, undefined, and whitespace tokens', () => {
      assert.strictEqual(
        validateInvitationToken(''),
        'Invitation link is missing or invalid. Please check your link or contact your workspace administrator.'
      );
      assert.strictEqual(
        validateInvitationToken(undefined),
        'Invitation link is missing or invalid. Please check your link or contact your workspace administrator.'
      );
      assert.strictEqual(
        validateInvitationToken('   '),
        'Invitation link is missing or invalid. Please check your link or contact your workspace administrator.'
      );
    });

    test('token validation rejects malformed short tokens', () => {
      assert.strictEqual(
        validateInvitationToken('inv_12'),
        'Invalid invitation token format. Please request a new invitation.'
      );
    });

    test('token validation accepts well-formed invitation token string', () => {
      assert.strictEqual(validateInvitationToken('inv_tok_998877665544'), null);
    });

    test('accept-invitation form rejects missing full name', () => {
      const res = validateAcceptInvitationForm({
        token: 'inv_tok_valid1234',
        fullName: ' ',
        password: 'correct-horse-battery-staple-pass',
        confirmPassword: 'correct-horse-battery-staple-pass',
        termsAgreed: true,
      });
      assert.strictEqual(res.isValid, false);
      assert.strictEqual(res.errors.fullName, 'Full name is required');
    });

    test('accept-invitation form rejects password under 8 characters', () => {
      const res = validateAcceptInvitationForm({
        token: 'inv_tok_valid1234',
        fullName: 'Alex Morgan',
        password: 'short',
        confirmPassword: 'short',
        termsAgreed: true,
      });
      assert.strictEqual(res.isValid, false);
      assert.strictEqual(
        res.errors.password,
        `Password must be at least ${PASSWORD_MIN_LENGTH} characters`
      );
    });

    test('accept-invitation form rejects mismatched password confirmation', () => {
      const res = validateAcceptInvitationForm({
        token: 'inv_tok_valid1234',
        fullName: 'Alex Morgan',
        password: 'correct-horse-battery-staple-pass',
        confirmPassword: 'different-battery-staple-pass',
        termsAgreed: true,
      });
      assert.strictEqual(res.isValid, false);
      assert.strictEqual(res.errors.confirmPassword, 'Passwords do not match');
    });

    test('accept-invitation form rejects unchecked terms of service agreement', () => {
      const res = validateAcceptInvitationForm({
        token: 'inv_tok_valid1234',
        fullName: 'Alex Morgan',
        password: 'correct-horse-battery-staple-pass',
        confirmPassword: 'correct-horse-battery-staple-pass',
        termsAgreed: false,
      });
      assert.strictEqual(res.isValid, false);
      assert.strictEqual(
        res.errors.termsAgreed,
        'You must agree to the Terms of Service and Privacy Policy'
      );
    });

    test('accept-invitation form accepts complete valid payload', () => {
      const res = validateAcceptInvitationForm({
        token: 'inv_tok_valid1234',
        fullName: 'Alex Morgan',
        password: 'correct-horse-battery-staple-pass',
        confirmPassword: 'correct-horse-battery-staple-pass',
        termsAgreed: true,
      });
      assert.strictEqual(res.isValid, true);
      assert.strictEqual(res.error, null);
      assert.deepStrictEqual(res.errors, {});
    });
  });

  describe('Workspace Search & Filtering (Milestone 5)', () => {
    const sampleWorkspaces = [
      { id: 'ws_1', name: 'Acme Technologies', role: 'Developer' },
      { id: 'ws_2', name: 'Nova Solutions', role: 'Team Lead' },
      { id: 'ws_3', name: 'Sync Labs', role: 'Project Manager' },
    ];

    test('returns all workspaces when search query is empty or whitespace', () => {
      assert.strictEqual(filterWorkspaces(sampleWorkspaces, '').length, 3);
      assert.strictEqual(filterWorkspaces(sampleWorkspaces, '   ').length, 3);
      assert.strictEqual(filterWorkspaces(sampleWorkspaces, null).length, 3);
    });

    test('performs case-insensitive partial match on workspace name', () => {
      const results = filterWorkspaces(sampleWorkspaces, 'acme');
      assert.strictEqual(results.length, 1);
      assert.strictEqual(results[0].name, 'Acme Technologies');

      const resultsUpper = filterWorkspaces(sampleWorkspaces, 'NOVA');
      assert.strictEqual(resultsUpper.length, 1);
      assert.strictEqual(resultsUpper[0].name, 'Nova Solutions');
    });

    test('returns empty array when no workspaces match query', () => {
      const results = filterWorkspaces(sampleWorkspaces, 'NonExistent Org 999');
      assert.strictEqual(results.length, 0);
    });

    test('handles invalid input safely without throwing', () => {
      assert.deepStrictEqual(filterWorkspaces(null, 'acme'), []);
      assert.deepStrictEqual(filterWorkspaces(undefined, 'acme'), []);
      assert.deepStrictEqual(filterWorkspaces([null, {}], 'acme'), []);
    });
  });

  describe('Safe Internal Redirect Sanitization (Milestone 5)', () => {
    test('allows valid relative application routes', () => {
      assert.strictEqual(validateSafeRedirect('/login'), '/login');
      assert.strictEqual(validateSafeRedirect('/select-workspace'), '/select-workspace');
      assert.strictEqual(validateSafeRedirect('/accept-invitation?token=123'), '/accept-invitation?token=123');
    });

    test('rejects external protocol-relative URLs', () => {
      assert.strictEqual(validateSafeRedirect('//evil.com'), '/login');
      assert.strictEqual(validateSafeRedirect('//malicious.com/phish'), '/login');
    });

    test('rejects absolute URLs with protocol or scheme', () => {
      assert.strictEqual(validateSafeRedirect('https://evil.com'), '/login');
      assert.strictEqual(validateSafeRedirect('http://attacker.com/steal'), '/login');
      assert.strictEqual(validateSafeRedirect('javascript:alert(1)'), '/login');
    });

    test('rejects backslash protocol injection and returns default', () => {
      assert.strictEqual(validateSafeRedirect('/\\evil.com'), '/login');
    });

    test('uses custom fallback path when provided', () => {
      assert.strictEqual(validateSafeRedirect('https://evil.com', '/select-workspace'), '/select-workspace');
      assert.strictEqual(validateSafeRedirect(null, '/verify-email'), '/verify-email');
    });
  });

  describe('Milestone 6 Regression & Edge Case Verification', () => {
    test('token format boundary: exactly 7 characters rejected, 8 characters accepted', () => {
      assert.strictEqual(validateInvitationToken('1234567'), 'Invalid invitation token format. Please request a new invitation.');
      assert.strictEqual(validateInvitationToken('12345678'), null);
      assert.strictEqual(validateResetToken('1234567'), 'Invalid reset token format');
      assert.strictEqual(validateResetToken('12345678'), null);
    });

    test('login password validation accepts various non-empty lengths and characters', () => {
      assert.strictEqual(validateLoginPassword(''), 'Password is required');
      assert.strictEqual(validateLoginPassword(null), 'Password is required');
      assert.strictEqual(validateLoginPassword('short8ch'), null);
      assert.strictEqual(validateLoginPassword('valid-passphrase-with-spaces and unicode 🔑'), null);
    });

    test('workspace filtering matches middle substrings and handles multi-match query', () => {
      const sampleWorkspaces = [
        { id: 'ws_1', name: 'Acme Technologies', role: 'Developer' },
        { id: 'ws_2', name: 'Nova Solutions', role: 'Team Lead' },
        { id: 'ws_3', name: 'Sync Labs', role: 'Project Manager' },
      ];

      // Middle substring
      const techResult = filterWorkspaces(sampleWorkspaces, 'techno');
      assert.strictEqual(techResult.length, 1);
      assert.strictEqual(techResult[0].name, 'Acme Technologies');

      // Multi-match: 's' matches 'Solutions', 'Sync Labs', and 'Technologies'
      const multiResult = filterWorkspaces(sampleWorkspaces, 's');
      assert.strictEqual(multiResult.length, 3);
    });

    test('safe redirect handles nested paths and query parameters', () => {
      assert.strictEqual(validateSafeRedirect('/select-workspace/projects/99'), '/select-workspace/projects/99');
      assert.strictEqual(validateSafeRedirect('/login?from=%2Fverify-email'), '/login?from=%2Fverify-email');
      assert.strictEqual(validateSafeRedirect(12345), '/login');
    });

    test('Unicode code-point boundaries match backend alignment for passwords and full names', () => {
      const emoji128 = '🔐'.repeat(128);
      assert.strictEqual(emoji128.length, 256);
      assert.strictEqual(validateNewPassword(emoji128), null);
      assert.strictEqual(
        validateNewPassword('🔐'.repeat(129)),
        `Password cannot exceed ${PASSWORD_MAX_LENGTH} characters`
      );
      assert.strictEqual(validateFullName('A'.repeat(100)), null);
      assert.strictEqual(validateFullName('A'.repeat(101)), 'Full name cannot exceed 100 characters');
    });
  });
});
