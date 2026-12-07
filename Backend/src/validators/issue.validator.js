import { z } from 'zod';
import { IssueStatus, Priority } from '@prisma/client';
import { createValidationPolicy } from '../middleware/validateRequest.js';
import {
  countUnicodeCodePoints,
  isWellFormedUnicode,
  requiredStringField,
  wrapStrictPlainObjectSchema,
} from './registration.validator.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ISSUE_PUBLIC_FIELDS = Object.freeze([
  'title',
  'description',
  'projectId',
  'priority',
  'assigneeMembershipId',
  'status',
]);

export const ISSUE_VALIDATION_MESSAGES = Object.freeze({
  summary: 'Please check your issue details.',
  rootPlainObject: 'Issue payload must be a plain JSON object.',
  titleRequired: 'Issue title is required.',
  titleType: 'Issue title must be a string.',
  titleInvalidChars: 'Issue title contains invalid characters.',
  titleLength: 'Issue title must be between 2 and 200 characters.',
  descriptionType: 'Issue description must be a string.',
  descriptionInvalidChars: 'Issue description contains invalid characters.',
  descriptionLength: 'Issue description must not exceed 4000 characters.',
  projectIdInvalid: 'Project identifier must be a valid UUID.',
  assigneeInvalid: 'Assignee identifier must be a valid UUID.',
  priorityInvalid: 'Priority must be LOW, MEDIUM, HIGH, or CRITICAL.',
  statusInvalid: 'Issue status must be OPEN, IN_PROGRESS, RESOLVED, or CLOSED.',
  updateEmpty: 'At least one issue field must be provided for update.',
});

export const CREATE_ISSUE_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: ISSUE_VALIDATION_MESSAGES.summary,
  allowedFields: ['title', 'description', 'projectId', 'priority', 'assigneeMembershipId'],
  allowedFieldMessages: {
    title: [
      ISSUE_VALIDATION_MESSAGES.titleRequired,
      ISSUE_VALIDATION_MESSAGES.titleType,
      ISSUE_VALIDATION_MESSAGES.titleInvalidChars,
      ISSUE_VALIDATION_MESSAGES.titleLength,
    ],
    description: [
      ISSUE_VALIDATION_MESSAGES.descriptionType,
      ISSUE_VALIDATION_MESSAGES.descriptionInvalidChars,
      ISSUE_VALIDATION_MESSAGES.descriptionLength,
    ],
    projectId: [ISSUE_VALIDATION_MESSAGES.projectIdInvalid],
    priority: [ISSUE_VALIDATION_MESSAGES.priorityInvalid],
    assigneeMembershipId: [ISSUE_VALIDATION_MESSAGES.assigneeInvalid],
  },
  allowedRootMessages: [ISSUE_VALIDATION_MESSAGES.rootPlainObject],
});

export const UPDATE_ISSUE_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: ISSUE_VALIDATION_MESSAGES.summary,
  allowedFields: ['title', 'description', 'priority', 'assigneeMembershipId', 'status'],
  allowedFieldMessages: {
    title: [
      ISSUE_VALIDATION_MESSAGES.titleType,
      ISSUE_VALIDATION_MESSAGES.titleInvalidChars,
      ISSUE_VALIDATION_MESSAGES.titleLength,
    ],
    description: [
      ISSUE_VALIDATION_MESSAGES.descriptionType,
      ISSUE_VALIDATION_MESSAGES.descriptionInvalidChars,
      ISSUE_VALIDATION_MESSAGES.descriptionLength,
    ],
    priority: [ISSUE_VALIDATION_MESSAGES.priorityInvalid],
    assigneeMembershipId: [ISSUE_VALIDATION_MESSAGES.assigneeInvalid],
    status: [ISSUE_VALIDATION_MESSAGES.statusInvalid],
  },
  allowedRootMessages: [
    ISSUE_VALIDATION_MESSAGES.rootPlainObject,
    ISSUE_VALIDATION_MESSAGES.updateEmpty,
  ],
});

const issueTitleSchema = requiredStringField(
  ISSUE_VALIDATION_MESSAGES.titleRequired,
  ISSUE_VALIDATION_MESSAGES.titleType
)
  .superRefine((val, ctx) => {
    if (!isWellFormedUnicode(val) || val.includes('\0')) {
      ctx.addIssue({ code: 'custom', message: ISSUE_VALIDATION_MESSAGES.titleInvalidChars });
      return;
    }
    const len = countUnicodeCodePoints(val.trim());
    if (len < 2 || len > 200) {
      ctx.addIssue({ code: 'custom', message: ISSUE_VALIDATION_MESSAGES.titleLength });
    }
  })
  .transform((val) => val.trim());

const optionalDescriptionSchema = z
  .union([
    z.null(),
    z
      .string({ error: ISSUE_VALIDATION_MESSAGES.descriptionType })
      .superRefine((val, ctx) => {
        if (!isWellFormedUnicode(val) || val.includes('\0')) {
          ctx.addIssue({
            code: 'custom',
            message: ISSUE_VALIDATION_MESSAGES.descriptionInvalidChars,
          });
          return;
        }
        if (countUnicodeCodePoints(val.trim()) > 4000) {
          ctx.addIssue({
            code: 'custom',
            message: ISSUE_VALIDATION_MESSAGES.descriptionLength,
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

export const createIssueSchema = wrapStrictPlainObjectSchema(
  z.strictObject({
    title: issueTitleSchema,
    description: optionalDescriptionSchema,
    projectId: optionalUuidSchema(ISSUE_VALIDATION_MESSAGES.projectIdInvalid),
    priority: z
      .enum(Object.values(Priority), { error: ISSUE_VALIDATION_MESSAGES.priorityInvalid })
      .optional()
      .default(Priority.MEDIUM),
    assigneeMembershipId: optionalUuidSchema(ISSUE_VALIDATION_MESSAGES.assigneeInvalid),
  }),
  ISSUE_VALIDATION_MESSAGES.rootPlainObject
);

export const updateIssueSchema = wrapStrictPlainObjectSchema(
  z
    .strictObject({
      title: issueTitleSchema.optional(),
      description: optionalDescriptionSchema,
      priority: z
        .enum(Object.values(Priority), { error: ISSUE_VALIDATION_MESSAGES.priorityInvalid })
        .optional(),
      assigneeMembershipId: optionalUuidSchema(ISSUE_VALIDATION_MESSAGES.assigneeInvalid),
      status: z
        .enum(Object.values(IssueStatus), { error: ISSUE_VALIDATION_MESSAGES.statusInvalid })
        .optional(),
    })
    .superRefine((data, ctx) => {
      if (!Object.values(data).some((v) => v !== undefined)) {
        ctx.addIssue({
          code: 'custom',
          message: ISSUE_VALIDATION_MESSAGES.updateEmpty,
        });
      }
    }),
  ISSUE_VALIDATION_MESSAGES.rootPlainObject
);
