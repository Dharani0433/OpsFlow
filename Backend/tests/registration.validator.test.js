import {
  registrationSchema,
  REGISTRATION_VALIDATION_LIMITS,
  isValidRegistrationEmail,
} from '../src/validators/registration.validator.js';

function buildValidInput(overrides = {}) {
  return {
    companyName: 'TechNova Solutions',
    fullName: 'Alice Johnson',
    email: 'alice@technova.example',
    password: '  Secure Passphrase 123!  ',
    confirmPassword: '  Secure Passphrase 123!  ',
    acceptTerms: true,
    ...overrides,
  };
}

describe('OpsFlow Registration Validator Unit Tests (Milestone B4.7)', () => {
  test('accepts and normalizes valid registration payload while preserving exact password', () => {
    const rawPassword = '  \tCafé-OpsFlow-🔐-Naïve  ';
    const result = registrationSchema.safeParse(
      buildValidInput({
        companyName: '  TechNova Solutions  ',
        fullName: '  Alice Johnson  ',
        email: '  Alice.Johnson+Tag@Sub.TechNova.COM  ',
        password: rawPassword,
        confirmPassword: rawPassword,
        acceptTerms: true,
      })
    );

    expect(result.success).toBe(true);
    expect(result.data).toEqual({
      companyName: 'TechNova Solutions',
      fullName: 'Alice Johnson',
      email: 'alice.johnson+tag@sub.technova.com',
      password: rawPassword,
      confirmPassword: rawPassword,
      acceptTerms: true,
    });
  });

  test.each([null, undefined, 'string', 42, true, [], ['a'], new Date(), Buffer.from('x')])(
    'rejects non-plain-object root input %p',
    (badRoot) => {
      const result = registrationSchema.safeParse(badRoot);
      expect(result.success).toBe(false);
    }
  );

  test.each(['companyName', 'fullName', 'email', 'password', 'confirmPassword', 'acceptTerms'])(
    'rejects missing required field: %s',
    (field) => {
      const input = buildValidInput();
      delete input[field];
      const result = registrationSchema.safeParse(input);

      expect(result.success).toBe(false);
      expect(result.error.issues.some((i) => i.path[0] === field)).toBe(true);
    }
  );

  test.each([
    { role: 'OWNER' },
    { membershipRole: 'ADMIN' },
    { status: 'ACTIVE' },
    { userId: '11111111-1111-4111-8111-111111111111' },
    { organizationId: '22222222-2222-4222-8222-222222222222' },
    { slug: 'forced-slug' },
    { passwordHash: '$argon2id$...' },
    { emailVerified: true },
    { emailVerifiedAt: new Date().toISOString() },
    { unexpectedExtra: 'value' },
  ])('rejects unexpected field %p', (extra) => {
    const result = registrationSchema.safeParse(buildValidInput(extra));
    expect(result.success).toBe(false);
    expect(result.error.issues.some((i) => i.code === 'unrecognized_keys')).toBe(true);
  });

  test('enforces companyName boundaries (2-150 Unicode code points after trim) and rejects NUL/malformed Unicode', () => {
    expect(registrationSchema.safeParse(buildValidInput({ companyName: ' A ' })).success).toBe(false);
    expect(registrationSchema.safeParse(buildValidInput({ companyName: 'A'.repeat(151) })).success).toBe(false);
    expect(registrationSchema.safeParse(buildValidInput({ companyName: 'Acme\0Corp' })).success).toBe(false);
    expect(registrationSchema.safeParse(buildValidInput({ companyName: 'Acme\uD800Corp' })).success).toBe(false);

    expect(registrationSchema.safeParse(buildValidInput({ companyName: '  AB  ' })).success).toBe(true);
    expect(registrationSchema.safeParse(buildValidInput({ companyName: '🏢'.repeat(150) })).success).toBe(true);
  });

  test('enforces fullName boundaries (2-100 Unicode code points after trim) and rejects NUL/malformed Unicode', () => {
    expect(registrationSchema.safeParse(buildValidInput({ fullName: ' A ' })).success).toBe(false);
    expect(registrationSchema.safeParse(buildValidInput({ fullName: 'B'.repeat(101) })).success).toBe(false);
    expect(registrationSchema.safeParse(buildValidInput({ fullName: 'Alice\0User' })).success).toBe(false);
    expect(registrationSchema.safeParse(buildValidInput({ fullName: 'Alice\uDFFFUser' })).success).toBe(false);

    expect(registrationSchema.safeParse(buildValidInput({ fullName: '  Al  ' })).success).toBe(true);
    expect(registrationSchema.safeParse(buildValidInput({ fullName: '🧑'.repeat(100) })).success).toBe(true);
  });

  test('enforces password Unicode code-point boundaries (8-128) and preserves NFC vs NFD cleanly', () => {
    // 7 emojis = 14 UTF-16 units, 7 code points -> must fail
    const sevenEmojis = '🔐'.repeat(7);
    expect(
      registrationSchema.safeParse(buildValidInput({ password: sevenEmojis, confirmPassword: sevenEmojis }))
        .success
    ).toBe(false);

    // 8 emojis = 8 code points -> must pass
    const eightEmojis = '🔐'.repeat(8);
    expect(
      registrationSchema.safeParse(buildValidInput({ password: eightEmojis, confirmPassword: eightEmojis }))
        .success
    ).toBe(true);

    // 128 emojis -> must pass
    const maxEmojis = '🔐'.repeat(128);
    expect(
      registrationSchema.safeParse(buildValidInput({ password: maxEmojis, confirmPassword: maxEmojis }))
        .success
    ).toBe(true);

    // 129 emojis -> must fail
    const overMaxEmojis = '🔐'.repeat(129);
    expect(
      registrationSchema.safeParse(buildValidInput({ password: overMaxEmojis, confirmPassword: overMaxEmojis }))
        .success
    ).toBe(false);

    // Unpaired surrogate in password rejected
    expect(
      registrationSchema.safeParse(
        buildValidInput({ password: 'Valid\uD800Pass123', confirmPassword: 'Valid\uD800Pass123' })
      ).success
    ).toBe(false);

    // NFC vs NFD mismatch rejected by confirmPassword comparison (not silently normalized)
    const nfc = 'caf\u00e9-passphrase';
    const nfd = 'cafe\u0301-passphrase';
    expect(
      registrationSchema.safeParse(buildValidInput({ password: nfc, confirmPassword: nfd })).success
    ).toBe(false);
  });

  test('rejects password confirmation mismatch (exact whitespace/case check)', () => {
    const res = registrationSchema.safeParse(
      buildValidInput({ password: 'Password123', confirmPassword: 'Password123 ' })
    );
    expect(res.success).toBe(false);
    expect(res.error.issues[0].path).toEqual(['confirmPassword']);
  });

  test.each([false, 'true', 1, 0, null, 'yes'])(
    'requires strictly boolean true for acceptTerms (rejects %p)',
    (badTerms) => {
      const res = registrationSchema.safeParse(buildValidInput({ acceptTerms: badTerms }));
      expect(res.success).toBe(false);
    }
  );

  test('regression: preserves exact approved email validation policy and bounds (<= 254 chars)', () => {
    expect(REGISTRATION_VALIDATION_LIMITS.emailMaxLength).toBe(254);

    // Accepted canonical/enterprise formats
    for (const good of [
      'user@example.com',
      'user.name+ops@sub.company.co.uk',
      'owner@example.test',
      `${'a'.repeat(64)}@${'b'.repeat(60)}.com`,
    ]) {
      expect(isValidRegistrationEmail(good)).toBe(true);
      expect(registrationSchema.safeParse(buildValidInput({ email: `  ${good.toUpperCase()}  ` })).success).toBe(
        true
      );
    }

    // Rejected formats
    for (const bad of [
      '',
      'plainaddress',
      '@missinglocal.com',
      'user@localhost',
      'user@domain.c',
      'user name@domain.com',
      'user..dot@domain.com',
      '.user@domain.com',
      'user.@domain.com',
      'user@sub..domain.com',
      `${'a'.repeat(65)}@domain.com`,
      `${'a'.repeat(60)}@${'b'.repeat(190)}.com`,
      'alice\0@example.com',
      'alice\uD800@example.com',
    ]) {
      expect(registrationSchema.safeParse(buildValidInput({ email: bad })).success).toBe(false);
    }
  });

  test.each([
    ['companyName', [123, true, null, {}, ['Acme']]],
    ['fullName', [123, false, null, {}, ['Alice']]],
    ['email', [123, true, null, {}, ['alice@example.com']]],
    ['password', [123, true, null, {}, ['Pass123!']]],
    ['confirmPassword', [123, false, null, {}, ['Pass123!']]],
  ])('rejects non-string types for required string field: %s', (field, badValues) => {
    for (const badValue of badValues) {
      const result = registrationSchema.safeParse(buildValidInput({ [field]: badValue }));
      expect(result.success).toBe(false);
      expect(result.error.issues.some((i) => i.path[0] === field)).toBe(true);
    }
  });

  test('accepts exact 254-character valid email and rejects exact 255-character email satisfying label/TLD format', () => {
    // 64 + 1 (@) + 61 + 1 + 61 + 1 + 61 + 1 + 3 (com) = 254 chars, every label <= 61
    const exact254Email = `${'a'.repeat(64)}@${'b'.repeat(61)}.${'c'.repeat(61)}.${'d'.repeat(61)}.com`;
    expect(exact254Email.length).toBe(254);
    expect(isValidRegistrationEmail(exact254Email)).toBe(true);
    expect(registrationSchema.safeParse(buildValidInput({ email: exact254Email })).success).toBe(true);

    // 64 + 1 (@) + 62 + 1 + 61 + 1 + 61 + 1 + 3 (com) = 255 chars, every label <= 62
    const exact255Email = `${'a'.repeat(64)}@${'b'.repeat(62)}.${'c'.repeat(61)}.${'d'.repeat(61)}.com`;
    expect(exact255Email.length).toBe(255);
    expect(isValidRegistrationEmail(exact255Email)).toBe(false);
    expect(registrationSchema.safeParse(buildValidInput({ email: exact255Email })).success).toBe(false);
  });

  test('preserves NFC and NFD passwords identically when matching, while rejecting NFC vs NFD mismatch', () => {
    const nfc = 'caf\u00e9-OpsFlow-123';
    const nfd = 'cafe\u0301-OpsFlow-123';

    const nfcRes = registrationSchema.safeParse(
      buildValidInput({ password: nfc, confirmPassword: nfc })
    );
    expect(nfcRes.success).toBe(true);
    expect(nfcRes.data.password).toBe(nfc);

    const nfdRes = registrationSchema.safeParse(
      buildValidInput({ password: nfd, confirmPassword: nfd })
    );
    expect(nfdRes.success).toBe(true);
    expect(nfdRes.data.password).toBe(nfd);

    const mismatchRes = registrationSchema.safeParse(
      buildValidInput({ password: nfc, confirmPassword: nfd })
    );
    expect(mismatchRes.success).toBe(false);
    expect(mismatchRes.error.issues.some((i) => i.path[0] === 'confirmPassword')).toBe(true);
  });

  test('rejects actual JSON-parsed special own properties (__proto__, constructor, prototype) without prototype pollution', () => {
    const rawCombined =
      '{"companyName":"TechNova Solutions","fullName":"Alice Johnson","email":"alice@technova.example","password":"Secure Pass 123!","confirmPassword":"Secure Pass 123!","acceptTerms":true,"__proto__":{"polluted":"yes"},"constructor":"bad","prototype":"bad"}';
    const parsedCombined = JSON.parse(rawCombined);

    const resCombined = registrationSchema.safeParse(parsedCombined);
    expect(resCombined.success).toBe(false);
    expect(resCombined.error.issues.some((i) => i.code === 'unrecognized_keys')).toBe(true);
    expect(({}).polluted).toBeUndefined();

    for (const specialKey of ['__proto__', 'constructor', 'prototype']) {
      const jsonText = `{"companyName":"TechNova Solutions","fullName":"Alice Johnson","email":"alice@technova.example","password":"Secure Pass 123!","confirmPassword":"Secure Pass 123!","acceptTerms":true,"${specialKey}":{"polluted":"yes"}}`;
      const parsedSingle = JSON.parse(jsonText);
      const resSingle = registrationSchema.safeParse(parsedSingle);
      expect(resSingle.success).toBe(false);
      expect(resSingle.error.issues.some((i) => i.code === 'unrecognized_keys')).toBe(true);
    }

    // Non-enumerable own `constructor` property must also be rejected
    const withNonEnum = buildValidInput();
    Object.defineProperty(withNonEnum, 'constructor', { value: 'stealth', enumerable: false });
    const resNonEnum = registrationSchema.safeParse(withNonEnum);
    expect(resNonEnum.success).toBe(false);
    expect(resNonEnum.error.issues.some((i) => i.code === 'unrecognized_keys')).toBe(true);
    expect(({}).polluted).toBeUndefined();
  });
});
