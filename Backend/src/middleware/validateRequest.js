import contentType from 'content-type';

const DEFAULT_SUMMARY_MESSAGE = 'Please check your submitted details.';
const DEFAULT_ROOT_TYPE_MESSAGE = 'Request body must be a valid JSON object.';
const DEFAULT_UNRECOGNIZED_KEYS_MESSAGE = 'Unexpected fields are not allowed.';
const DEFAULT_ROOT_GENERIC_MESSAGE = 'Invalid request payload.';
const DEFAULT_FIELD_GENERIC_MESSAGE = 'Invalid field value.';

const SAFE_DEFAULT_ROOT_MESSAGES = Object.freeze([
  DEFAULT_ROOT_TYPE_MESSAGE,
  DEFAULT_UNRECOGNIZED_KEYS_MESSAGE,
  DEFAULT_ROOT_GENERIC_MESSAGE,
]);

/**
 * Tracks validation policies genuinely constructed via `createValidationPolicy`
 * and stores immutable public error snapshots keyed by `RequestValidationError` instance.
 */
const registeredValidationPolicies = new WeakSet();
const policyLookups = new WeakMap();
const publicValidationPayloads = new WeakMap();

/**
 * Normalizes a non-empty summary string or returns the safe default summary.
 *
 * @param {unknown} value
 * @returns {string}
 */
function normalizeStaticString(value, fallback) {
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

/**
 * Creates a frozen, internally registered feature validation policy defining:
 * - Approved public summary message
 * - Exact public field allowlist (no regex authorization)
 * - Exact approved static error messages per field and for root `body`
 *
 * @param {Object} config
 * @param {string} [config.summaryMessage]
 * @param {Iterable<string>} [config.allowedFields]
 * @param {Record<string, Iterable<string>>} [config.allowedFieldMessages]
 * @param {Iterable<string>} [config.allowedRootMessages]
 * @returns {Object} Immutable registered validation policy
 */
export function createValidationPolicy(config = {}) {
  const safeConfig = config && typeof config === 'object' ? config : {};

  const summaryMessage = normalizeStaticString(
    safeConfig.summaryMessage,
    DEFAULT_SUMMARY_MESSAGE
  );

  const allowedFieldsList = [];
  const allowedFieldsSet = new Set();
  if (safeConfig.allowedFields && typeof safeConfig.allowedFields[Symbol.iterator] === 'function') {
    for (const field of safeConfig.allowedFields) {
      if (typeof field === 'string' && field.length > 0 && field !== 'body' && !allowedFieldsSet.has(field)) {
        allowedFieldsSet.add(field);
        allowedFieldsList.push(field);
      }
    }
  }

  const allowedFieldMessagesMap = new Map();
  const rawFieldMessages =
    safeConfig.allowedFieldMessages && typeof safeConfig.allowedFieldMessages === 'object'
      ? safeConfig.allowedFieldMessages
      : {};

  for (const field of allowedFieldsList) {
    const entries = rawFieldMessages[field];
    const messageSet = new Set([DEFAULT_FIELD_GENERIC_MESSAGE]);
    if (entries && typeof entries[Symbol.iterator] === 'function') {
      for (const msg of entries) {
        if (typeof msg === 'string' && msg.length > 0) {
          messageSet.add(msg);
        }
      }
    }
    allowedFieldMessagesMap.set(field, messageSet);
  }

  const allowedRootMessagesSet = new Set(SAFE_DEFAULT_ROOT_MESSAGES);
  if (
    safeConfig.allowedRootMessages &&
    typeof safeConfig.allowedRootMessages[Symbol.iterator] === 'function'
  ) {
    for (const msg of safeConfig.allowedRootMessages) {
      if (typeof msg === 'string' && msg.length > 0) {
        allowedRootMessagesSet.add(msg);
      }
    }
  }

  const frozenAllowedFields = Object.freeze(allowedFieldsList);
  const frozenFieldMessagesObj = {};
  for (const [field, msgSet] of allowedFieldMessagesMap.entries()) {
    frozenFieldMessagesObj[field] = Object.freeze(Array.from(msgSet));
  }

  const policy = Object.freeze({
    summaryMessage,
    allowedFields: frozenAllowedFields,
    allowedFieldMessages: Object.freeze(frozenFieldMessagesObj),
    allowedRootMessages: Object.freeze(Array.from(allowedRootMessagesSet)),
  });

  registeredValidationPolicies.add(policy);
  policyLookups.set(policy, {
    summaryMessage,
    allowedFieldsSet,
    allowedFieldMessagesMap,
    allowedRootMessagesSet,
  });

  return policy;
}

export const DEFAULT_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: DEFAULT_SUMMARY_MESSAGE,
  allowedFields: [],
  allowedFieldMessages: {},
  allowedRootMessages: SAFE_DEFAULT_ROOT_MESSAGES,
});

/**
 * Resolves a trusted policy lookup structure; any unrecognized/untrusted object
 * falls back strictly to `DEFAULT_VALIDATION_POLICY`.
 *
 * @param {unknown} candidatePolicy
 */
function resolveTrustedPolicyLookup(candidatePolicy) {
  if (
    candidatePolicy &&
    typeof candidatePolicy === 'object' &&
    registeredValidationPolicies.has(candidatePolicy)
  ) {
    return policyLookups.get(candidatePolicy);
  }
  return policyLookups.get(DEFAULT_VALIDATION_POLICY);
}

/**
 * Sanitizes and deduplicates `{ field, message }` entries strictly against a trusted policy.
 * Never echoes unapproved fields, dynamic paths, extra properties, or arbitrary messages.
 *
 * @param {Array<Object>} rawEntries
 * @param {ReturnType<typeof resolveTrustedPolicyLookup>} policyLookup
 * @returns {ReadonlyArray<Readonly<{ field: string, message: string }>>}
 */
function buildControlledErrorEntries(rawEntries, policyLookup) {
  const source = Array.isArray(rawEntries) ? rawEntries : [];
  const deduplicated = [];
  const seen = new Set();

  for (const entry of source) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }

    const candidateField = entry.field;
    const isApprovedField =
      typeof candidateField === 'string' && policyLookup.allowedFieldsSet.has(candidateField);

    const field = isApprovedField ? candidateField : 'body';
    const rawMessage = entry.message;

    let safeMessage;
    if (field === 'body') {
      safeMessage =
        typeof rawMessage === 'string' && policyLookup.allowedRootMessagesSet.has(rawMessage)
          ? rawMessage
          : DEFAULT_ROOT_GENERIC_MESSAGE;
    } else {
      const approvedMessages = policyLookup.allowedFieldMessagesMap.get(field);
      safeMessage =
        typeof rawMessage === 'string' && approvedMessages?.has(rawMessage)
          ? rawMessage
          : DEFAULT_FIELD_GENERIC_MESSAGE;
    }

    const dedupeKey = `${field}\u0000${safeMessage}`;
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      deduplicated.push(Object.freeze({ field, message: safeMessage }));
    }
  }

  if (deduplicated.length === 0) {
    deduplicated.push(
      Object.freeze({
        field: 'body',
        message: DEFAULT_ROOT_GENERIC_MESSAGE,
      })
    );
  }

  return Object.freeze(deduplicated);
}

/**
 * Converts a Zod issue into an approved `{ field, message }` entry using ONLY
 * an exact public field allowlist and exact static message allowlist.
 *
 * @param {Object} issue
 * @param {ReturnType<typeof resolveTrustedPolicyLookup>} policyLookup
 * @returns {{ field: string, message: string }}
 */
function mapZodIssueWithPolicy(issue, policyLookup) {
  if (!issue || typeof issue !== 'object') {
    return {
      field: 'body',
      message: DEFAULT_ROOT_GENERIC_MESSAGE,
    };
  }

  // Never reflect unrecognized key names (including __proto__, constructor, prototype, or attacker keys)
  if (issue.code === 'unrecognized_keys') {
    return {
      field: 'body',
      message: DEFAULT_UNRECOGNIZED_KEYS_MESSAGE,
    };
  }

  const path = Array.isArray(issue.path) ? issue.path : [];

  if (path.length === 0) {
    if (issue.code === 'invalid_type') {
      return {
        field: 'body',
        message: DEFAULT_ROOT_TYPE_MESSAGE,
      };
    }

    const rootMessage =
      typeof issue.message === 'string' && policyLookup.allowedRootMessagesSet.has(issue.message)
        ? issue.message
        : DEFAULT_ROOT_GENERIC_MESSAGE;

    return {
      field: 'body',
      message: rootMessage,
    };
  }

  // Authorize ONLY exact single-segment allowlisted public fields (no regex matching)
  const isApprovedSingleField =
    path.length === 1 &&
    typeof path[0] === 'string' &&
    policyLookup.allowedFieldsSet.has(path[0]);

  if (!isApprovedSingleField) {
    return {
      field: 'body',
      message: DEFAULT_ROOT_GENERIC_MESSAGE,
    };
  }

  const field = path[0];
  const approvedFieldMessages = policyLookup.allowedFieldMessagesMap.get(field);
  const safeMessage =
    typeof issue.message === 'string' && approvedFieldMessages?.has(issue.message)
      ? issue.message
      : DEFAULT_FIELD_GENERIC_MESSAGE;

  return { field, message: safeMessage };
}

/**
 * Sanitized error thrown by `validateRequest` middleware when request body
 * schema validation fails. Stores an immutable, allowlist-filtered public payload.
 */
export class RequestValidationError extends Error {
  /**
   * @param {string} [message] - Approved summary validation error message
   * @param {Array<{ field: string, message: string }>} [errors] - Candidate field-level error list
   * @param {Object} [policy] - Trusted policy returned by `createValidationPolicy`
   */
  constructor(message, errors = [], policy = DEFAULT_VALIDATION_POLICY) {
    const policyLookup = resolveTrustedPolicyLookup(policy);
    const safeSummary =
      typeof message === 'string' && message === policyLookup.summaryMessage
        ? message
        : policyLookup.summaryMessage;

    super(safeSummary);

    const controlledErrors = buildControlledErrorEntries(errors, policyLookup);
    const frozenPayload = Object.freeze({
      success: false,
      code: 'VALIDATION_ERROR',
      message: safeSummary,
      errors: controlledErrors,
    });

    this.name = 'RequestValidationError';

    Object.defineProperty(this, 'message', {
      value: safeSummary,
      writable: false,
      configurable: false,
      enumerable: false,
    });
    Object.defineProperty(this, 'code', {
      value: 'VALIDATION_ERROR',
      writable: false,
      configurable: false,
      enumerable: true,
    });
    Object.defineProperty(this, 'statusCode', {
      value: 400,
      writable: false,
      configurable: false,
      enumerable: true,
    });
    Object.defineProperty(this, 'errors', {
      value: controlledErrors,
      writable: false,
      configurable: false,
      enumerable: true,
    });

    publicValidationPayloads.set(this, frozenPayload);
  }
}

/**
 * Returns a fresh frozen public error response for a `RequestValidationError` instance
 * using the unforgeable WeakMap snapshot created at construction time.
 *
 * @param {unknown} err
 * @returns {Readonly<{ success: false, code: 'VALIDATION_ERROR', message: string, errors: ReadonlyArray<Readonly<{ field: string, message: string }>> }>}
 */
export function getPublicValidationErrorPayload(err) {
  const cached = err instanceof RequestValidationError ? publicValidationPayloads.get(err) : null;
  if (cached) {
    return Object.freeze({
      success: false,
      code: 'VALIDATION_ERROR',
      message: cached.message,
      errors: Object.freeze(cached.errors.map((entry) => Object.freeze({ field: entry.field, message: entry.message }))),
    });
  }

  return Object.freeze({
    success: false,
    code: 'VALIDATION_ERROR',
    message: DEFAULT_SUMMARY_MESSAGE,
    errors: Object.freeze([
      Object.freeze({
        field: 'body',
        message: DEFAULT_ROOT_GENERIC_MESSAGE,
      }),
    ]),
  });
}

/**
 * Resolves options passed to `validateRequest(schema, options)`.
 * Accepts either a registered policy directly, `{ policy }`, or explicit policy fields
 * (`summaryMessage`/`message`, `allowedFields`, `allowedFieldMessages`, `allowedRootMessages`).
 *
 * @param {Object} options
 */
function resolveMiddlewarePolicy(options) {
  if (!options || typeof options !== 'object') {
    return DEFAULT_VALIDATION_POLICY;
  }

  if (registeredValidationPolicies.has(options)) {
    return options;
  }

  if (options.policy && registeredValidationPolicies.has(options.policy)) {
    return options.policy;
  }

  const hasCustomPolicyFields =
    options.allowedFields !== undefined ||
    options.allowedFieldMessages !== undefined ||
    options.allowedRootMessages !== undefined ||
    options.summaryMessage !== undefined ||
    options.message !== undefined;

  if (!hasCustomPolicyFields) {
    return DEFAULT_VALIDATION_POLICY;
  }

  return createValidationPolicy({
    summaryMessage: options.summaryMessage ?? options.message,
    allowedFields: options.allowedFields,
    allowedFieldMessages: options.allowedFieldMessages,
    allowedRootMessages: options.allowedRootMessages,
  });
}

/**
 * Reusable Express middleware factory validating `req.body` against a Zod-compatible schema.
 * Populates `req.validatedBody` on success and forwards sanitized `RequestValidationError`
 * (or internal error on unexpected validator faults) to Express error handling.
 *
 * @param {{ safeParse: Function }} schema - Zod schema exposing `safeParse`
 * @param {Object} [options] - Registered policy object or explicit policy configuration
 * @returns {import('express').RequestHandler}
 */
export function validateRequest(schema, options = {}) {
  const policy = resolveMiddlewarePolicy(options);
  const policyLookup = resolveTrustedPolicyLookup(policy);

  return function validateRequestMiddleware(req, _res, next) {
    if (!schema || typeof schema.safeParse !== 'function') {
      return next(new Error('Invalid validation schema configuration'));
    }

    let parseResult;
    try {
      parseResult = schema.safeParse(req?.body);
    } catch (_err) {
      return next(new Error('Unexpected error during request validation'));
    }

    if (!parseResult || parseResult.success !== true) {
      const rawIssues = Array.isArray(parseResult?.error?.issues)
        ? parseResult.error.issues
        : [];

      const mappedIssues = rawIssues.map((issue) => mapZodIssueWithPolicy(issue, policyLookup));

      return next(
        new RequestValidationError(policyLookup.summaryMessage, mappedIssues, policy)
      );
    }

    req.validatedBody = parseResult.data;
    return next();
  };
}

/**
 * Middleware enforcing `Content-Type: application/json` (supporting valid RFC 9110
 * media-type parameters such as `charset=utf-8`), completely independent of request-body
 * presence. Empty JSON bodies proceed to body parsing and schema validation (HTTP 400);
 * missing, malformed, or unsupported media types return HTTP 415 before body parsing.
 *
 * @returns {import('express').RequestHandler}
 */
export function requireJsonContentType() {
  return function requireJsonContentTypeMiddleware(req, res, next) {
    const rawContentType = req?.headers?.['content-type'];
    if (typeof rawContentType !== 'string' || rawContentType.trim().length === 0) {
      return res.status(415).json({
        success: false,
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'Content-Type must be application/json.',
      });
    }

    let parsedType;
    try {
      parsedType = contentType.parse(rawContentType);
    } catch (_err) {
      return res.status(415).json({
        success: false,
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'Content-Type must be application/json.',
      });
    }

    if (parsedType?.type?.toLowerCase() !== 'application/json') {
      return res.status(415).json({
        success: false,
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'Content-Type must be application/json.',
      });
    }

    return next();
  };
}