import { z } from 'zod';
import { MembershipRole, ProjectStatus } from '@prisma/client';
import { createValidationPolicy } from '../middleware/validateRequest.js';
import {
  countUnicodeCodePoints,
  isWellFormedUnicode,
  requiredStringField,
  wrapStrictPlainObjectSchema,
} from './registration.validator.js';

export const PROJECT_PUBLIC_FIELDS = Object.freeze([
  'name',
  'code',
  'description',
  'status',
  'startDate',
  'dueDate',
]);

export const PROJECT_MEMBER_PUBLIC_FIELDS = Object.freeze(['membershipId', 'role']);

const PROJECT_CODE_REGEX = /^[A-Z0-9][A-Z0-9_-]{1,19}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EDITABLE_STATUSES = [
  ProjectStatus.PLANNED,
  ProjectStatus.ACTIVE,
  ProjectStatus.ON_HOLD,
  ProjectStatus.COMPLETED,
];
const CREATABLE_STATUSES = [ProjectStatus.PLANNED, ProjectStatus.ACTIVE, ProjectStatus.ON_HOLD];

export const PROJECT_VALIDATION_MESSAGES = Object.freeze({
  summary: 'Please check your project details.',
  rootPlainObject: 'Project payload must be a plain JSON object.',
  nameRequired: 'Project name is required.',
  nameType: 'Project name must be a string.',
  nameInvalidChars: 'Project name contains invalid characters.',
  nameLength: 'Project name must be between 2 and 150 characters.',
  codeRequired: 'Project code is required.',
  codeType: 'Project code must be a string.',
  codeFormat:
    'Project code must be 2 to 20 characters using uppercase letters, numbers, hyphens, or underscores.',
  descriptionType: 'Project description must be a string.',
  descriptionInvalidChars: 'Project description contains invalid characters.',
  descriptionLength: 'Project description must not exceed 4000 characters.',
  statusInvalid: 'Project status is invalid.',
  dateInvalid: 'Date must be a valid ISO date string.',
  dateOrder: 'Due date must be on or after the start date.',
  updateEmpty: 'At least one project field must be provided for update.',
  memberSummary: 'Please check project member details.',
  memberRootPlainObject: 'Project member payload must be a plain JSON object.',
  membershipIdRequired: 'Member identifier is required.',
  membershipIdInvalid: 'Member identifier must be a valid UUID.',
  memberRoleRequired: 'Project role is required.',
  memberRoleInvalid: 'Project role is invalid.',
});

export const CREATE_PROJECT_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: PROJECT_VALIDATION_MESSAGES.summary,
  allowedFields: PROJECT_PUBLIC_FIELDS,
  allowedFieldMessages: {
    name: [
      PROJECT_VALIDATION_MESSAGES.nameRequired,
      PROJECT_VALIDATION_MESSAGES.nameType,
      PROJECT_VALIDATION_MESSAGES.nameInvalidChars,
      PROJECT_VALIDATION_MESSAGES.nameLength,
    ],
    code: [
      PROJECT_VALIDATION_MESSAGES.codeRequired,
      PROJECT_VALIDATION_MESSAGES.codeType,
      PROJECT_VALIDATION_MESSAGES.codeFormat,
    ],
    description: [
      PROJECT_VALIDATION_MESSAGES.descriptionType,
      PROJECT_VALIDATION_MESSAGES.descriptionInvalidChars,
      PROJECT_VALIDATION_MESSAGES.descriptionLength,
    ],
    status: [PROJECT_VALIDATION_MESSAGES.statusInvalid],
    startDate: [PROJECT_VALIDATION_MESSAGES.dateInvalid],
    dueDate: [PROJECT_VALIDATION_MESSAGES.dateInvalid, PROJECT_VALIDATION_MESSAGES.dateOrder],
  },
  allowedRootMessages: [PROJECT_VALIDATION_MESSAGES.rootPlainObject],
});

export const UPDATE_PROJECT_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: PROJECT_VALIDATION_MESSAGES.summary,
  allowedFields: PROJECT_PUBLIC_FIELDS,
  allowedFieldMessages: {
    name: [
      PROJECT_VALIDATION_MESSAGES.nameType,
      PROJECT_VALIDATION_MESSAGES.nameInvalidChars,
      PROJECT_VALIDATION_MESSAGES.nameLength,
    ],
    code: [PROJECT_VALIDATION_MESSAGES.codeType, PROJECT_VALIDATION_MESSAGES.codeFormat],
    description: [
      PROJECT_VALIDATION_MESSAGES.descriptionType,
      PROJECT_VALIDATION_MESSAGES.descriptionInvalidChars,
      PROJECT_VALIDATION_MESSAGES.descriptionLength,
    ],
    status: [PROJECT_VALIDATION_MESSAGES.statusInvalid],
    startDate: [PROJECT_VALIDATION_MESSAGES.dateInvalid],
    dueDate: [PROJECT_VALIDATION_MESSAGES.dateInvalid, PROJECT_VALIDATION_MESSAGES.dateOrder],
  },
  allowedRootMessages: [
    PROJECT_VALIDATION_MESSAGES.rootPlainObject,
    PROJECT_VALIDATION_MESSAGES.updateEmpty,
  ],
});

export const PROJECT_MEMBER_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: PROJECT_VALIDATION_MESSAGES.memberSummary,
  allowedFields: PROJECT_MEMBER_PUBLIC_FIELDS,
  allowedFieldMessages: {
    membershipId: [
      PROJECT_VALIDATION_MESSAGES.membershipIdRequired,
      PROJECT_VALIDATION_MESSAGES.membershipIdInvalid,
    ],
    role: [
      PROJECT_VALIDATION_MESSAGES.memberRoleRequired,
      PROJECT_VALIDATION_MESSAGES.memberRoleInvalid,
    ],
  },
  allowedRootMessages: [PROJECT_VALIDATION_MESSAGES.memberRootPlainObject],
});

const projectNameSchema = requiredStringField(
  PROJECT_VALIDATION_MESSAGES.nameRequired,
  PROJECT_VALIDATION_MESSAGES.nameType
)
  .superRefine((val, ctx) => {
    if (!isWellFormedUnicode(val) || val.includes('\0')) {
      ctx.addIssue({ code: 'custom', message: PROJECT_VALIDATION_MESSAGES.nameInvalidChars });
      return;
    }
    const len = countUnicodeCodePoints(val.trim());
    if (len < 2 || len > 150) {
      ctx.addIssue({ code: 'custom', message: PROJECT_VALIDATION_MESSAGES.nameLength });
    }
  })
  .transform((val) => val.trim());

const projectCodeSchema = requiredStringField(
  PROJECT_VALIDATION_MESSAGES.codeRequired,
  PROJECT_VALIDATION_MESSAGES.codeType
)
  .superRefine((val, ctx) => {
    if (!isWellFormedUnicode(val) || val.includes('\0')) {
      ctx.addIssue({ code: 'custom', message: PROJECT_VALIDATION_MESSAGES.codeFormat });
      return;
    }
    const normalized = val.trim().toUpperCase();
    if (!PROJECT_CODE_REGEX.test(normalized)) {
      ctx.addIssue({ code: 'custom', message: PROJECT_VALIDATION_MESSAGES.codeFormat });
    }
  })
  .transform((val) => val.trim().toUpperCase());

const optionalDescriptionSchema = z
  .union([
    z.null(),
    z
      .string({ error: PROJECT_VALIDATION_MESSAGES.descriptionType })
      .superRefine((val, ctx) => {
        if (!isWellFormedUnicode(val) || val.includes('\0')) {
          ctx.addIssue({
            code: 'custom',
            message: PROJECT_VALIDATION_MESSAGES.descriptionInvalidChars,
          });
          return;
        }
        if (countUnicodeCodePoints(val.trim()) > 4000) {
          ctx.addIssue({
            code: 'custom',
            message: PROJECT_VALIDATION_MESSAGES.descriptionLength,
          });
        }
      })
      .transform((val) => {
        const trimmed = val.trim();
        return trimmed.length > 0 ? trimmed : null;
      }),
  ])
  .optional();

const optionalDateSchema = z
  .union([
    z.null(),
    z
      .string({ error: PROJECT_VALIDATION_MESSAGES.dateInvalid })
      .superRefine((val, ctx) => {
        const parsed = new Date(val);
        if (val.trim().length === 0 || Number.isNaN(parsed.getTime())) {
          ctx.addIssue({ code: 'custom', message: PROJECT_VALIDATION_MESSAGES.dateInvalid });
        }
      })
      .transform((val) => new Date(val)),
  ])
  .optional();

export const createProjectSchema = wrapStrictPlainObjectSchema(
  z
    .strictObject({
      name: projectNameSchema,
      code: projectCodeSchema,
      description: optionalDescriptionSchema,
      status: z
        .enum(CREATABLE_STATUSES, { error: PROJECT_VALIDATION_MESSAGES.statusInvalid })
        .optional()
        .default(ProjectStatus.PLANNED),
      startDate: optionalDateSchema,
      dueDate: optionalDateSchema,
    })
    .superRefine((data, ctx) => {
      if (data.startDate && data.dueDate && data.dueDate.getTime() < data.startDate.getTime()) {
        ctx.addIssue({
          code: 'custom',
          path: ['dueDate'],
          message: PROJECT_VALIDATION_MESSAGES.dateOrder,
        });
      }
    }),
  PROJECT_VALIDATION_MESSAGES.rootPlainObject
);

export const updateProjectSchema = wrapStrictPlainObjectSchema(
  z
    .strictObject({
      name: projectNameSchema.optional(),
      code: projectCodeSchema.optional(),
      description: optionalDescriptionSchema,
      status: z
        .enum(EDITABLE_STATUSES, { error: PROJECT_VALIDATION_MESSAGES.statusInvalid })
        .optional(),
      startDate: optionalDateSchema,
      dueDate: optionalDateSchema,
    })
    .superRefine((data, ctx) => {
      const hasAnyField = Object.values(data).some((v) => v !== undefined);
      if (!hasAnyField) {
        ctx.addIssue({
          code: 'custom',
          message: PROJECT_VALIDATION_MESSAGES.updateEmpty,
        });
      }
      if (data.startDate && data.dueDate && data.dueDate.getTime() < data.startDate.getTime()) {
        ctx.addIssue({
          code: 'custom',
          path: ['dueDate'],
          message: PROJECT_VALIDATION_MESSAGES.dateOrder,
        });
      }
    }),
  PROJECT_VALIDATION_MESSAGES.rootPlainObject
);

export const projectMemberSchema = wrapStrictPlainObjectSchema(
  z.strictObject({
    membershipId: requiredStringField(
      PROJECT_VALIDATION_MESSAGES.membershipIdRequired,
      PROJECT_VALIDATION_MESSAGES.membershipIdInvalid
    ).superRefine((val, ctx) => {
      if (!UUID_REGEX.test(val.trim())) {
        ctx.addIssue({ code: 'custom', message: PROJECT_VALIDATION_MESSAGES.membershipIdInvalid });
      }
    }).transform((val) => val.trim()),
    role: z.enum(Object.values(MembershipRole), {
      error: PROJECT_VALIDATION_MESSAGES.memberRoleInvalid,
    }),
  }),
  PROJECT_VALIDATION_MESSAGES.memberRootPlainObject
);
