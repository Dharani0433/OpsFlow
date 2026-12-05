import {
  SLUG_CONSTRAINTS,
  SLUG_ERROR_CODES,
  SlugError,
  generateBaseSlug,
  generateSlugCandidate,
  isValidSlug,
} from '../src/utils/slug.js';

describe('OpsFlow Organization Slug Generation Utility (Milestone B4.5)', () => {
  describe('1. Normal Slug Generation', () => {
    const standardExamples = [
      { input: 'TechNova Solutions', expected: 'technova-solutions' },
      { input: 'TechNova Solutions Pvt. Ltd.', expected: 'technova-solutions-pvt-ltd' },
      { input: 'ABC & Co.', expected: 'abc-co' },
      { input: 'TCS', expected: 'tcs' },
      { input: '123 Technologies', expected: '123-technologies' },
    ];

    test.each(standardExamples)(
      'converts "$input" into "$expected"',
      ({ input, expected }) => {
        expect(generateBaseSlug(input)).toBe(expected);
      }
    );

    test('handles uppercase and mixed-case names', () => {
      expect(generateBaseSlug('GLOBAL ENTERPRISE CORP')).toBe('global-enterprise-corp');
      expect(generateBaseSlug('OpSfLoW SyStEmS')).toBe('opsflow-systems');
    });

    test('collapses multiple spaces into single hyphens', () => {
      expect(generateBaseSlug('Acme     Cloud     Platform')).toBe('acme-cloud-platform');
    });

    test('converts tabs and newline separators within names into single hyphens', () => {
      expect(generateBaseSlug('Tech\tNova\nSolutions\r\nInc')).toBe('tech-nova-solutions-inc');
    });

    test('replaces punctuation and special characters cleanly', () => {
      expect(generateBaseSlug('OpsFlow @ Enterprise / SaaS & DevOps!')).toBe(
        'opsflow-enterprise-saas-devops'
      );
      expect(generateBaseSlug('Alpha_Beta.Gamma+Delta')).toBe('alpha-beta-gamma-delta');
    });

    test('preserves single internal hyphens and collapses consecutive hyphens', () => {
      expect(generateBaseSlug('multi-tenant-cloud-ops')).toBe('multi-tenant-cloud-ops');
      expect(generateBaseSlug('multi---tenant--ops')).toBe('multi-tenant-ops');
    });

    test('supports numeric names', () => {
      expect(generateBaseSlug('42')).toBe('42');
      expect(generateBaseSlug('2026')).toBe('2026');
      expect(generateBaseSlug('7')).toBe('7-workspace');
    });

    test('strips leading and trailing separators and whitespace', () => {
      expect(generateBaseSlug('---Acme Corp---')).toBe('acme-corp');
      expect(generateBaseSlug('   *** OpsFlow Labs ***   ')).toBe('opsflow-labs');
    });
  });

  describe('2. Unicode Normalization, Fallbacks & Input Rejection', () => {
    test('normalizes accented Latin characters via NFKD', () => {
      expect(generateBaseSlug('Café Technologies')).toBe('cafe-technologies');
      expect(generateBaseSlug('Über Naïve Façade Résumé')).toBe('uber-naive-facade-resume');
      expect(generateBaseSlug('\uFB01nance Labs')).toBe('finance-labs');
      expect(generateBaseSlug('ＡＢＣ Fullwidth')).toBe('abc-fullwidth');
    });

    test('strips Unicode combining diacritical marks cleanly', () => {
      expect(generateBaseSlug('Cafe\u0301 & e\u0301clair')).toBe('cafe-eclair');
    });

    test('falls back to "workspace" for Tamil, Japanese, Cyrillic, emoji-only, and punctuation-only names', () => {
      expect(generateBaseSlug('தமிழ் நிறுவனம்')).toBe('workspace');
      expect(generateBaseSlug('日本株式会社')).toBe('workspace');
      expect(generateBaseSlug('Корпорация Восток')).toBe('workspace');
      expect(generateBaseSlug('🚀🔥🏢')).toBe('workspace');
      expect(generateBaseSlug('!!!')).toBe('workspace');
      expect(generateBaseSlug('---___---')).toBe('workspace');
    });

    test('extracts ASCII parts from mixed ASCII and non-Latin Unicode names', () => {
      expect(generateBaseSlug('OpsFlow 東京 Lab')).toBe('opsflow-lab');
      expect(generateBaseSlug('Café தமிழ் Tech')).toBe('cafe-tech');
    });

    const malformedUnicodeInputs = [
      '\uD800',
      '\uDFFF',
      'Ops\uD800Flow',
      'Tech\uDC00Nova',
      '\uDC00\uD800',
    ];

    test.each(malformedUnicodeInputs)(
      'rejects malformed Unicode input containing unpaired surrogates without leaking input',
      (badUnicode) => {
        let caught;
        try {
          generateBaseSlug(badUnicode);
        } catch (err) {
          caught = err;
        }
        expect(caught).toBeInstanceOf(SlugError);
        expect(caught.code).toBe(SLUG_ERROR_CODES.INVALID_ORGANIZATION_NAME);
        expect(caught.message).not.toContain(badUnicode);
      }
    );

    const invalidNameInputs = [
      null,
      undefined,
      123,
      true,
      false,
      {},
      ['Acme'],
      '',
      ' ',
      '   \t\n\r  ',
    ];

    test.each(invalidNameInputs)(
      'rejects empty, whitespace-only, and non-string inputs cleanly: %p',
      (badInput) => {
        expect(() => generateBaseSlug(badInput)).toThrow(SlugError);
        try {
          generateBaseSlug(badInput);
        } catch (err) {
          expect(err.code).toBe(SLUG_ERROR_CODES.INVALID_ORGANIZATION_NAME);
        }
      }
    );
  });

  describe('3. Length Boundaries & Truncation', () => {
    test('appends "-workspace" for single-character ASCII results', () => {
      expect(generateBaseSlug('X')).toBe('x-workspace');
      expect(generateBaseSlug('  z  ')).toBe('z-workspace');
      expect(generateBaseSlug('!A!')).toBe('a-workspace');
    });

    test('accepts two-character results directly without fallback suffix', () => {
      expect(generateBaseSlug('AB')).toBe('ab');
      expect(generateBaseSlug('X Y')).toBe('x-y');
    });

    test('preserves slugs of exactly 100 characters', () => {
      const exact100 = 'a'.repeat(100);
      const result = generateBaseSlug(exact100);
      expect(result).toBe(exact100);
      expect(result.length).toBe(100);
      expect(isValidSlug(result)).toBe(true);
    });

    test('truncates inputs exceeding 100 characters without trailing hyphens', () => {
      const over100 = 'a'.repeat(120);
      const result = generateBaseSlug(over100);
      expect(result.length).toBe(100);
      expect(isValidSlug(result)).toBe(true);

      // Hyphen sits at index 99 (100th char) when truncated to 100
      const hyphenAt100 = `${'a'.repeat(99)} bb`;
      const truncated = generateBaseSlug(hyphenAt100);
      expect(truncated).toBe('a'.repeat(99));
      expect(truncated.length).toBe(99);
      expect(truncated.endsWith('-')).toBe(false);
      expect(isValidSlug(truncated)).toBe(true);
    });
  });

  describe('4. Candidate Slug Generation (generateSlugCandidate)', () => {
    test('returns unchanged base slug on first attempt (explicit or default)', () => {
      expect(generateSlugCandidate('technova-solutions')).toBe('technova-solutions');
      expect(generateSlugCandidate('technova-solutions', 1)).toBe('technova-solutions');
      expect(generateSlugCandidate('workspace', 1)).toBe('workspace');
    });

    test('appends sequential and multi-digit suffixes deterministically', () => {
      expect(generateSlugCandidate('technova-solutions', 2)).toBe('technova-solutions-2');
      expect(generateSlugCandidate('technova-solutions', 3)).toBe('technova-solutions-3');
      expect(generateSlugCandidate('workspace', 2)).toBe('workspace-2');
      expect(generateSlugCandidate('technova-solutions', 42)).toBe('technova-solutions-42');
      expect(generateSlugCandidate('technova-solutions', 1000)).toBe('technova-solutions-1000');
    });

    test('truncates maximum-length base cleanly to fit suffix within 100 characters', () => {
      const maxBase = 'a'.repeat(100);
      const cand2 = generateSlugCandidate(maxBase, 2);
      expect(cand2).toBe(`${'a'.repeat(98)}-2`);
      expect(cand2.length).toBe(100);
      expect(isValidSlug(cand2)).toBe(true);

      const cand100 = generateSlugCandidate(maxBase, 100);
      expect(cand100).toBe(`${'a'.repeat(96)}-100`);
      expect(cand100.length).toBe(100);
      expect(isValidSlug(cand100)).toBe(true);
    });

    test('strips trailing hyphen after truncation so consecutive hyphens never occur', () => {
      // Base of 100 chars where index 96 is '-' ('a'.repeat(96) + '-xyz')
      const baseWithHyphen = `${'a'.repeat(96)}-xyz`;
      expect(baseWithHyphen.length).toBe(100);

      // Attempt 10 has suffix '-10' (length 3), leaving maxBaseLength = 97 -> slices to 'a'*96 + '-'
      const candidate = generateSlugCandidate(baseWithHyphen, 10);
      expect(candidate).toBe(`${'a'.repeat(96)}-10`);
      expect(candidate.includes('--')).toBe(false);
      expect(candidate.length).toBe(99);
      expect(isValidSlug(candidate)).toBe(true);
    });

    test('supports Number.MAX_SAFE_INTEGER as attempt while remaining <= 100 chars', () => {
      const maxBase = 'b'.repeat(100);
      const candidate = generateSlugCandidate(maxBase, Number.MAX_SAFE_INTEGER);
      expect(candidate).toBe(`${'b'.repeat(83)}-${Number.MAX_SAFE_INTEGER}`);
      expect(candidate.length).toBe(100);
      expect(isValidSlug(candidate)).toBe(true);
    });

    const invalidAttempts = [
      0,
      -1,
      -100,
      1.5,
      NaN,
      Infinity,
      -Infinity,
      '2',
      null,
      {},
      Number.MAX_SAFE_INTEGER + 1,
    ];

    test.each(invalidAttempts)(
      'rejects invalid attempt value %p with INVALID_ATTEMPT error',
      (badAttempt) => {
        expect(() => generateSlugCandidate('technova-solutions', badAttempt)).toThrow(SlugError);
        try {
          generateSlugCandidate('technova-solutions', badAttempt);
        } catch (err) {
          expect(err.code).toBe(SLUG_ERROR_CODES.INVALID_ATTEMPT);
        }
      }
    );

    const invalidBaseSlugs = [
      '',
      'a',
      'a'.repeat(101),
      'TechNova',
      '-technova',
      'technova-',
      'tech--nova',
      'tech nova',
      'technova\n',
      null,
      undefined,
      123,
    ];

    test.each(invalidBaseSlugs)(
      'rejects invalid baseSlug %p with INVALID_BASE_SLUG without exposing raw input',
      (badBase) => {
        let caught;
        try {
          generateSlugCandidate(badBase, 2);
        } catch (err) {
          caught = err;
        }
        expect(caught).toBeInstanceOf(SlugError);
        expect(caught.code).toBe(SLUG_ERROR_CODES.INVALID_BASE_SLUG);
        expect(caught.message).toBe('Base slug must satisfy slug format and length requirements');
        if (typeof badBase === 'string' && badBase.length > 1) {
          expect(caught.message).not.toContain(badBase);
        }
      }
    );
  });

  describe('5. Slug Validation (isValidSlug)', () => {
    test('accepts valid lowercase slugs within 2-100 character limits', () => {
      expect(isValidSlug('ab')).toBe(true);
      expect(isValidSlug('12')).toBe(true);
      expect(isValidSlug('technova-solutions')).toBe(true);
      expect(isValidSlug('a1-b2-c3')).toBe(true);
      expect(isValidSlug('a'.repeat(100))).toBe(true);
    });

    test('rejects uppercase characters', () => {
      expect(isValidSlug('TechNova')).toBe(false);
      expect(isValidSlug('AB')).toBe(false);
    });

    test('rejects leading, trailing, and consecutive hyphens', () => {
      expect(isValidSlug('-abc')).toBe(false);
      expect(isValidSlug('abc-')).toBe(false);
      expect(isValidSlug('abc--def')).toBe(false);
      expect(isValidSlug('--')).toBe(false);
    });

    test('explicitly rejects spaces, tabs, and trailing newline characters', () => {
      expect(isValidSlug('abc def')).toBe(false);
      expect(isValidSlug(' abc')).toBe(false);
      expect(isValidSlug('abc ')).toBe(false);
      expect(isValidSlug('abc\tdef')).toBe(false);
      expect(isValidSlug('abc\n')).toBe(false);
      expect(isValidSlug('abc\r\n')).toBe(false);
      expect(isValidSlug('\nabc')).toBe(false);
    });

    test('rejects empty, single-character, oversized, non-ASCII, and non-string values', () => {
      expect(isValidSlug('')).toBe(false);
      expect(isValidSlug('a')).toBe(false);
      expect(isValidSlug('a'.repeat(101))).toBe(false);
      expect(isValidSlug('café')).toBe(false);
      expect(isValidSlug('🚀🔥')).toBe(false);
      expect(isValidSlug(null)).toBe(false);
      expect(isValidSlug(undefined)).toBe(false);
      expect(isValidSlug(12345)).toBe(false);
      expect(isValidSlug(true)).toBe(false);
      expect(isValidSlug({})).toBe(false);
      expect(isValidSlug(['ab'])).toBe(false);
      expect(isValidSlug(Buffer.from('ab'))).toBe(false);
    });
  });

  describe('6. General Guarantees & Compatibility', () => {
    test('exposes immutable SLUG_CONSTRAINTS matching database schema bounds', () => {
      expect(Object.isFrozen(SLUG_CONSTRAINTS)).toBe(true);
      expect(SLUG_CONSTRAINTS.minLength).toBe(2);
      expect(SLUG_CONSTRAINTS.maxLength).toBe(100);
      expect(SLUG_CONSTRAINTS.fallbackSlug).toBe('workspace');
    });

    test('produces deterministic outputs across repeated invocations', () => {
      const rawName = 'Café TechNova & Partners Pvt. Ltd.';
      const first = generateBaseSlug(rawName);
      const second = generateBaseSlug(rawName);
      expect(first).toBe(second);
      expect(generateSlugCandidate(first, 5)).toBe(generateSlugCandidate(second, 5));
    });

    test('never leaks raw organization name inside thrown error messages', () => {
      const sensitiveName = '   \uD800   ';
      let caught;
      try {
        generateBaseSlug(sensitiveName);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(SlugError);
      expect(caught.message).not.toContain('\uD800');
    });

    test('all generated slugs across diverse corpus pass isValidSlug and lowercase check', () => {
      const inputs = [
        'TechNova Solutions',
        'X',
        'தமிழ் நிறுவனம்',
        'Café & Co.',
        'a'.repeat(150),
        '1234567890',
        '---OpsFlow---',
        '🚀 OpsFlow 🔥 2026',
      ];

      for (const name of inputs) {
        const base = generateBaseSlug(name);
        expect(isValidSlug(base)).toBe(true);
        expect(base).toBe(base.toLowerCase());
        expect(base.length).toBeGreaterThanOrEqual(2);
        expect(base.length).toBeLessThanOrEqual(100);

        for (const attempt of [1, 2, 10, 999]) {
          const candidate = generateSlugCandidate(base, attempt);
          expect(isValidSlug(candidate)).toBe(true);
          expect(candidate).toBe(candidate.toLowerCase());
          expect(candidate.length).toBeGreaterThanOrEqual(2);
          expect(candidate.length).toBeLessThanOrEqual(100);
        }
      }
    });
  });
});
