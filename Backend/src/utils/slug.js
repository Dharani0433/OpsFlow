/**
 * ============================================================================
 * OpsFlow Organization Slug Generation Utility (Milestone B4.5)
 * ============================================================================
 *
 * Pure, deterministic utility for converting organization display names into
 * URL-friendly identifiers and generating collision-retry candidate slugs.
 *
 * Independent of Express, Prisma, and PostgreSQL.
 * Compatible with existing PostgreSQL `organizations` constraints:
 * - "slug" VARCHAR(100) NOT NULL
 * - chk_organizations_slug_lowercase: "slug" = LOWER("slug")
 * - chk_organizations_slug_format:
 *   "slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length("slug") >= 2 AND length("slug") <= 100
 *
 * Note: Generated slugs are syntactically valid candidates only; database
 * uniqueness is enforced separately via uq_organizations_slug during registration.
 */

export const SLUG_CONSTRAINTS = Object.freeze({
  minLength: 2,
  maxLength: 100,
  fallbackSlug: 'workspace',
  singleCharSuffix: '-workspace',
});

export const SLUG_ERROR_CODES = Object.freeze({
  INVALID_ORGANIZATION_NAME: 'SLUG_INVALID_ORGANIZATION_NAME',
  INVALID_BASE_SLUG: 'SLUG_INVALID_BASE_SLUG',
  INVALID_ATTEMPT: 'SLUG_INVALID_ATTEMPT',
  GENERATION_FAILED: 'SLUG_GENERATION_FAILED',
});

const SLUG_FORMAT_REGEX = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Sanitized error class for slug utility validation and generation failures.
 * Never embeds raw user-provided organization names or slugs in error messages.
 */
export class SlugError extends Error {
  /**
   * @param {string} code - One of SLUG_ERROR_CODES
   * @param {string} message - Safe, sanitized diagnostic message
   * @param {number} [statusCode=400] - Suggested HTTP status code
   */
  constructor(code, message, statusCode = 400) {
    super(message);
    this.name = 'SlugError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

/**
 * Checks whether a string is well-formed UTF-16 without unpaired surrogates.
 *
 * @param {string} value
 * @returns {boolean}
 */
function isWellFormedUnicode(value) {
  if (typeof value.isWellFormed === 'function') {
    return value.isWellFormed();
  }

  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) {
        return false;
      }
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }
  return true;
}

/**
 * Validates whether a value satisfies all OpsFlow slug format and length rules.
 * Explicitly rejects non-strings, whitespace, and newline characters without
 * relying solely on JavaScript's `$` regex anchor.
 *
 * @param {unknown} slug
 * @returns {boolean}
 */
export function isValidSlug(slug) {
  if (typeof slug !== 'string') {
    return false;
  }

  if (slug.length < SLUG_CONSTRAINTS.minLength || slug.length > SLUG_CONSTRAINTS.maxLength) {
    return false;
  }

  // Explicitly reject whitespace, CR, and LF anywhere in the string
  if (/[\s\r\n]/.test(slug)) {
    return false;
  }

  // Explicit character-by-character check (lowercase ASCII letters, digits, single hyphens)
  for (let i = 0; i < slug.length; i += 1) {
    const code = slug.charCodeAt(i);
    const isLowerAscii = code >= 97 && code <= 122; // a-z
    const isDigit = code >= 48 && code <= 57; // 0-9
    const isHyphen = code === 45; // -

    if (!isLowerAscii && !isDigit && !isHyphen) {
      return false;
    }
  }

  if (slug.startsWith('-') || slug.endsWith('-') || slug.includes('--')) {
    return false;
  }

  return SLUG_FORMAT_REGEX.test(slug);
}

/**
 * Deterministically converts an organization display name into a valid base slug.
 * Does not modify the original input string or enforce organization-name business rules.
 *
 * @param {string} organizationName
 * @returns {string} Valid slug (2-100 chars, lowercase ASCII alphanumeric with single hyphens)
 */
export function generateBaseSlug(organizationName) {
  if (typeof organizationName !== 'string') {
    throw new SlugError(
      SLUG_ERROR_CODES.INVALID_ORGANIZATION_NAME,
      'Organization name must be a string',
      400
    );
  }

  if (organizationName.length === 0 || !/\S/.test(organizationName)) {
    throw new SlugError(
      SLUG_ERROR_CODES.INVALID_ORGANIZATION_NAME,
      'Organization name must contain at least one non-whitespace character',
      400
    );
  }

  if (!isWellFormedUnicode(organizationName)) {
    throw new SlugError(
      SLUG_ERROR_CODES.INVALID_ORGANIZATION_NAME,
      'Organization name contains malformed Unicode sequences',
      400
    );
  }

  // 1. NFKD normalization + strip combining marks + lowercase
  let slug = organizationName
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();

  // 2. Replace consecutive non-ASCII-alphanumeric runs with single hyphen, trim edge hyphens
  slug = slug.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

  // 3. Enforce max length and clean any trailing hyphen exposed by truncation
  if (slug.length > SLUG_CONSTRAINTS.maxLength) {
    slug = slug.slice(0, SLUG_CONSTRAINTS.maxLength).replace(/-+$/g, '');
  }

  // 4. Fallbacks when empty or single-character
  if (slug.length === 0) {
    slug = SLUG_CONSTRAINTS.fallbackSlug;
  } else if (slug.length === 1) {
    slug = `${slug}${SLUG_CONSTRAINTS.singleCharSuffix}`;
  }

  if (!isValidSlug(slug)) {
    throw new SlugError(
      SLUG_ERROR_CODES.GENERATION_FAILED,
      'Failed to generate a valid organization slug',
      500
    );
  }

  return slug;
}

/**
 * Generates a deterministic candidate slug for a given base slug and retry attempt.
 * Truncates the base slug cleanly if needed to fit the `-{attempt}` suffix within 100 chars.
 *
 * @param {string} baseSlug - Validated base slug
 * @param {number} [attempt=1] - Positive safe integer retry attempt (1 returns baseSlug unchanged)
 * @returns {string} Valid candidate slug (2-100 chars)
 */
export function generateSlugCandidate(baseSlug, attempt = 1) {
  if (!isValidSlug(baseSlug)) {
    throw new SlugError(
      SLUG_ERROR_CODES.INVALID_BASE_SLUG,
      'Base slug must satisfy slug format and length requirements',
      400
    );
  }

  if (typeof attempt !== 'number' || !Number.isSafeInteger(attempt) || attempt < 1) {
    throw new SlugError(
      SLUG_ERROR_CODES.INVALID_ATTEMPT,
      'Slug candidate attempt must be a positive safe integer',
      400
    );
  }

  if (attempt === 1) {
    return baseSlug;
  }

  const suffix = `-${attempt}`;
  const maxBaseLength = SLUG_CONSTRAINTS.maxLength - suffix.length;

  let truncatedBase =
    baseSlug.length > maxBaseLength ? baseSlug.slice(0, maxBaseLength) : baseSlug;
  truncatedBase = truncatedBase.replace(/-+$/g, '');

  const candidate = `${truncatedBase}${suffix}`;

  if (!isValidSlug(candidate)) {
    throw new SlugError(
      SLUG_ERROR_CODES.GENERATION_FAILED,
      'Failed to generate a valid slug candidate',
      500
    );
  }

  return candidate;
}
