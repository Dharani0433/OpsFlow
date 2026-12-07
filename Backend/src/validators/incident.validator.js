import { z } from 'zod';
import { IncidentStatus, Priority } from '@prisma/client';
import { createValidationPolicy } from '../middleware/validateRequest.js';
import {
  countUnicodeCodePoints,
  isWellFormedUnicode,
  requiredStringField,
  wrapStrictPlainObjectSchema,
} from './registration.validator.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const INCIDENT_VALIDATION_MESSAGES = Object.freeze({
  summary: 'Please check your incident details.',
  rootPlainObject: 'Incident payload must be a plain JSON object.',
  titleRequired: 'Incident title is required.',
  titleType: 'Incident title must be a string.',
  titleInvalidChars: 'Incident title contains invalid characters.',
  titleLength: 'Incident title must be between 2 and 200 characters.',
  descriptionType: 'Incident description must be a string.',
  descriptionInvalidChars: 'Incident description contains invalid characters.',
  descriptionLength: 'Incident description must not exceed 4000 characters.',
  projectIdInvalid: 'Project identifier must be a valid UUID.',
  commanderInvalid: 'Commander identifier must be a valid UUID.',
  priorityInvalid: 'Severity/priority must be LOW, MEDIUM, HIGH, or CRITICAL.',
  statusInvalid: 'Incident status must be OPEN, INVESTIGATING, MITIGATED, or RESOLVED.',
  updateEmpty: 'At least one incident field must be provided for update.',
});

export const CREATE_INCIDENT_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: INCIDENT_VALIDATION_MESSAGES.summary,
  allowedFields: ['title', 'description', 'projectId', 'priority', 'commanderMembershipId'],
  allowedFieldMessages: {
    title: [
      INCIDENT_VALIDATION_MESSAGES.titleRequired,
      INCIDENT_VALIDATION_MESSAGES.titleType,
      INCIDENT_VALIDATION_MESSAGES.titleInvalidChars,
      INCIDENT_VALIDATION_MESSAGES.titleLength,
    ],
    description: [
      INCIDENT_VALIDATION_MESSAGES.descriptionType,
      INCIDENT_VALIDATION_MESSAGES.descriptionInvalidChars,
      INCIDENT_VALIDATION_MESSAGES.descriptionLength,
    ],
    projectId: [INCIDENT_VALIDATION_MESSAGES.projectIdInvalid],
    priority: [INCIDENT_VALIDATION_MESSAGES.priorityInvalid],
    commanderMembershipId: [INCIDENT_VALIDATION_MESSAGES.commanderInvalid],
  },
  allowedRootMessages: [INCIDENT_VALIDATION_MESSAGES.rootPlainObject],
});

export const UPDATE_INCIDENT_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: INCIDENT_VALIDATION_MESSAGES.summary,
  allowedFields: ['title', 'description', 'priority', 'commanderMembershipId', 'status'],
  allowedFieldMessages: {
    title: [
      INCIDENT_VALIDATION_MESSAGES.titleType,
      INCIDENT_VALIDATION_MESSAGES.titleInvalidChars,
      INCIDENT_VALIDATION_MESSAGES.titleLength,
    ],
    description: [
      INCIDENT_VALIDATION_MESSAGES.descriptionType,
      INCIDENT_VALIDATION_MESSAGES.descriptionInvalidChars,
      INCIDENT_VALIDATION_MESSAGES.descriptionLength,
    ],
    priority: [INCIDENT_VALIDATION_MESSAGES.priorityInvalid],
    commanderMembershipId: [INCIDENT_VALIDATION_MESSAGES.commanderInvalid],
    status: [INCIDENT_VALIDATION_MESSAGES.statusInvalid],
  },
  allowedRootMessages: [
    INCIDENT_VALIDATION_MESSAGES.rootPlainObject,
    INCIDENT_VALIDATION_MESSAGES.updateEmpty,
  ],
});

const incidentTitleSchema = requiredStringField(
  INCIDENT_VALIDATION_MESSAGES.titleRequired,
  INCIDENT_VALIDATION_MESSAGES.titleType
)
  .superRefine((val, ctx) => {
    if (!isWellFormedUnicode(val) || val.includes('\0')) {
      ctx.addIssue({ code: 'custom', message: INCIDENT_VALIDATION_MESSAGES.titleInvalidChars });
      return;
    }
    const len = countUnicodeCodePoints(val.trim());
    if (len < 2 || len > 200) {
      ctx.addIssue({ code: 'custom', message: INCIDENT_VALIDATION_MESSAGES.titleLength });
    }
  })
  .transform((val) => val.trim());

const optionalDescriptionSchema = z
  .union([
    z.null(),
    z
      .string({ error: INCIDENT_VALIDATION_MESSAGES.descriptionType })
      .superRefine((val, ctx) => {
        if (!isWellFormedUnicode(val) || val.includes('\0')) {
          ctx.addIssue({
            code: 'custom',
            message: INCIDENT_VALIDATION_MESSAGES.descriptionInvalidChars,
          });
          return;
        }
        if (countUnicodeCodePoints(val.trim()) > 4000) {
          ctx.addIssue({
            code: 'custom',
            message: INCIDENT_VALIDATION_MESSAGES.descriptionLength,
          });
        }
      })
      .transform((val) => {
        const trimmed = val.trim();
        return trimmed.length > 0 ? trimmed : null;
      }),
  ])
  .optional();

function optionalUuidSchema(invalidMessage) {
  return z
    .union([
      z.null(),
      z
        .string({ error: invalidMessage })
        .superRefine((val, ctx) => {
          const trimmed = val.trim();
          if (trimmed.length > 0 && !UUID_REGEX.test(trimmed)) {
            ctx.addIssue({ code: 'custom', message: invalidMessage });
          }
        })
        .transform((val) => {
          const trimmed = val.trim();
          return trimmed.length > 0 ? trimmed : null;
        }),
    ])
    .optional();
}

export const createIncidentSchema = wrapStrictPlainObjectSchema(
  z.strictObject({
    title: incidentTitleSchema,
    description: optionalDescriptionSchema,
    projectId: optionalUuidSchema(INCIDENT_VALIDATION_MESSAGES.projectIdInvalid),
    priority: z
      .enum(Object.values(Priority), { error: INCIDENT_VALIDATION_MESSAGES.priorityInvalid })
      .optional()
      .default(Priority.HIGH),
    commanderMembershipId: optionalUuidSchema(INCIDENT_VALIDATION_MESSAGES.commanderInvalid),
  }),
  INCIDENT_VALIDATION_MESSAGES.rootPlainObject
);

export const updateIncidentSchema = wrapStrictPlainObjectSchema(
  z
    .strictObject({
      title: incidentTitleSchema.optional(),
      description: optionalDescriptionSchema,
      priority: z
        .enum(Object.values(Priority), { error: INCIDENT_VALIDATION_MESSAGES.priorityInvalid })
        .optional(),
      commanderMembershipId: optionalUuidSchema(INCIDENT_VALIDATION_MESSAGES.commanderInvalid),
      status: z
        .enum(Object.values(IncidentStatus), { error: INCIDENT_VALIDATION_MESSAGES.statusInvalid })
        .optional(),
    })
    .superRefine((data, ctx) => {
      if (!Object.values(data).some((v) => v !== undefined)) {
        ctx.addIssue({
          code: 'custom',
          message: INCIDENT_VALIDATION_MESSAGES.updateEmpty,
        });
      }
    }),
  INCIDENT_VALIDATION_MESSAGES.rootPlainObject
);
