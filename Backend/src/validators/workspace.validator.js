import { z } from 'zod';
import { createValidationPolicy } from '../middleware/validateRequest.js';
import { wrapStrictPlainObjectSchema } from './registration.validator.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const WORKSPACE_VALIDATION_MESSAGES = Object.freeze({
  summary: 'Please provide a valid workspace identifier.',
  rootPlainObject: 'Workspace selection payload must be a plain JSON object.',
  organizationIdRequired: 'Organization identifier is required.',
  organizationIdInvalid: 'Organization identifier must be a valid UUID.',
});

export const SELECT_WORKSPACE_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: WORKSPACE_VALIDATION_MESSAGES.summary,
  allowedFields: ['organizationId'],
  allowedFieldMessages: {
    organizationId: [
      WORKSPACE_VALIDATION_MESSAGES.organizationIdRequired,
      WORKSPACE_VALIDATION_MESSAGES.organizationIdInvalid,
    ],
  },
  allowedRootMessages: [WORKSPACE_VALIDATION_MESSAGES.rootPlainObject],
});

export const selectWorkspaceSchema = wrapStrictPlainObjectSchema(
  z
    .object({
      organizationId: z
        .string({ error: WORKSPACE_VALIDATION_MESSAGES.organizationIdRequired })
        .trim()
        .min(1, { error: WORKSPACE_VALIDATION_MESSAGES.organizationIdRequired })
        .regex(UUID_REGEX, { error: WORKSPACE_VALIDATION_MESSAGES.organizationIdInvalid }),
    })
    .strict(),
  WORKSPACE_VALIDATION_MESSAGES.rootPlainObject
);
