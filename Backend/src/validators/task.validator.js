import { z } from 'zod';
import { Priority, TaskStatus } from '@prisma/client';
import { createValidationPolicy } from '../middleware/validateRequest.js';
import {
  countUnicodeCodePoints,
  isWellFormedUnicode,
  requiredStringField,
  wrapStrictPlainObjectSchema,
} from './registration.validator.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const TASK_PUBLIC_FIELDS = Object.freeze([
  'title',
  'description',
  'priority',
  'dueDate',
  'assigneeMembershipId',
]);

export const TASK_TRANSITION_PUBLIC_FIELDS = Object.freeze(['status', 'comment']);
export const TASK_COMMENT_PUBLIC_FIELDS = Object.freeze(['body']);

export const TASK_VALIDATION_MESSAGES = Object.freeze({
  summary: 'Please check your task details.',
  rootPlainObject: 'Task payload must be a plain JSON object.',
  titleRequired: 'Task title is required.',
  titleType: 'Task title must be a string.',
  titleInvalidChars: 'Task title contains invalid characters.',
  titleLength: 'Task title must be between 2 and 200 characters.',
  descriptionType: 'Task description must be a string.',
  descriptionInvalidChars: 'Task description contains invalid characters.',
  descriptionLength: 'Task description must not exceed 5000 characters.',
  priorityInvalid: 'Task priority is invalid.',
  dueDateInvalid: 'Due date must be a valid ISO date string.',
  assigneeInvalid: 'Assignee must be a valid membership UUID.',
  updateEmpty: 'At least one task field must be provided for update.',
  transitionSummary: 'Please check the status transition payload.',
  statusRequired: 'Target task status is required.',
  statusInvalid: 'Target task status is invalid.',
  commentSummary: 'Please check your comment.',
  commentRequired: 'Comment body is required.',
  commentType: 'Comment body must be a string.',
  commentInvalidChars: 'Comment contains invalid characters.',
  commentLength: 'Comment must be between 1 and 2000 characters.',
});

export const CREATE_TASK_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: TASK_VALIDATION_MESSAGES.summary,
  allowedFields: TASK_PUBLIC_FIELDS,
  allowedFieldMessages: {
    title: [
      TASK_VALIDATION_MESSAGES.titleRequired,
      TASK_VALIDATION_MESSAGES.titleType,
      TASK_VALIDATION_MESSAGES.titleInvalidChars,
      TASK_VALIDATION_MESSAGES.titleLength,
    ],
    description: [
      TASK_VALIDATION_MESSAGES.descriptionType,
      TASK_VALIDATION_MESSAGES.descriptionInvalidChars,
      TASK_VALIDATION_MESSAGES.descriptionLength,
    ],
    priority: [TASK_VALIDATION_MESSAGES.priorityInvalid],
    dueDate: [TASK_VALIDATION_MESSAGES.dueDateInvalid],
    assigneeMembershipId: [TASK_VALIDATION_MESSAGES.assigneeInvalid],
  },
  allowedRootMessages: [TASK_VALIDATION_MESSAGES.rootPlainObject],
});

export const UPDATE_TASK_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: TASK_VALIDATION_MESSAGES.summary,
  allowedFields: TASK_PUBLIC_FIELDS,
  allowedFieldMessages: {
    title: [
      TASK_VALIDATION_MESSAGES.titleType,
      TASK_VALIDATION_MESSAGES.titleInvalidChars,
      TASK_VALIDATION_MESSAGES.titleLength,
    ],
    description: [
      TASK_VALIDATION_MESSAGES.descriptionType,
      TASK_VALIDATION_MESSAGES.descriptionInvalidChars,
      TASK_VALIDATION_MESSAGES.descriptionLength,
    ],
    priority: [TASK_VALIDATION_MESSAGES.priorityInvalid],
    dueDate: [TASK_VALIDATION_MESSAGES.dueDateInvalid],
    assigneeMembershipId: [TASK_VALIDATION_MESSAGES.assigneeInvalid],
  },
  allowedRootMessages: [
    TASK_VALIDATION_MESSAGES.rootPlainObject,
    TASK_VALIDATION_MESSAGES.updateEmpty,
  ],
});

export const TRANSITION_TASK_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: TASK_VALIDATION_MESSAGES.transitionSummary,
  allowedFields: TASK_TRANSITION_PUBLIC_FIELDS,
  allowedFieldMessages: {
    status: [TASK_VALIDATION_MESSAGES.statusRequired, TASK_VALIDATION_MESSAGES.statusInvalid],
    comment: [
      TASK_VALIDATION_MESSAGES.commentType,
      TASK_VALIDATION_MESSAGES.commentInvalidChars,
      TASK_VALIDATION_MESSAGES.commentLength,
    ],
  },
  allowedRootMessages: [TASK_VALIDATION_MESSAGES.rootPlainObject],
});

export const TASK_COMMENT_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: TASK_VALIDATION_MESSAGES.commentSummary,
  allowedFields: TASK_COMMENT_PUBLIC_FIELDS,
  allowedFieldMessages: {
    body: [
      TASK_VALIDATION_MESSAGES.commentRequired,
      TASK_VALIDATION_MESSAGES.commentType,
      TASK_VALIDATION_MESSAGES.commentInvalidChars,
      TASK_VALIDATION_MESSAGES.commentLength,
    ],
  },
  allowedRootMessages: [TASK_VALIDATION_MESSAGES.rootPlainObject],
});

const taskTitleSchema = requiredStringField(
  TASK_VALIDATION_MESSAGES.titleRequired,
  TASK_VALIDATION_MESSAGES.titleType
)
  .superRefine((val, ctx) => {
    if (!isWellFormedUnicode(val) || val.includes('\0')) {
      ctx.addIssue({ code: 'custom', message: TASK_VALIDATION_MESSAGES.titleInvalidChars });
      return;
    }
    const len = countUnicodeCodePoints(val.trim());
    if (len < 2 || len > 200) {
      ctx.addIssue({ code: 'custom', message: TASK_VALIDATION_MESSAGES.titleLength });
    }
  })
  .transform((val) => val.trim());

const optionalTaskDescriptionSchema = z
  .union([
    z.null(),
    z
      .string({ error: TASK_VALIDATION_MESSAGES.descriptionType })
      .superRefine((val, ctx) => {
        if (!isWellFormedUnicode(val) || val.includes('\0')) {
          ctx.addIssue({
            code: 'custom',
            message: TASK_VALIDATION_MESSAGES.descriptionInvalidChars,
          });
          return;
        }
        if (countUnicodeCodePoints(val.trim()) > 5000) {
          ctx.addIssue({ code: 'custom', message: TASK_VALIDATION_MESSAGES.descriptionLength });
        }
      })
      .transform((val) => {
        const trimmed = val.trim();
        return trimmed.length > 0 ? trimmed : null;
      }),
  ])
  .optional();

const optionalDueDateSchema = z
  .union([
    z.null(),
    z
      .string({ error: TASK_VALIDATION_MESSAGES.dueDateInvalid })
      .superRefine((val, ctx) => {
        const parsed = new Date(val);
        if (val.trim().length === 0 || Number.isNaN(parsed.getTime())) {
          ctx.addIssue({ code: 'custom', message: TASK_VALIDATION_MESSAGES.dueDateInvalid });
        }
      })
      .transform((val) => new Date(val)),
  ])
  .optional();

const optionalAssigneeSchema = z
  .union([
    z.null(),
    z
      .string({ error: TASK_VALIDATION_MESSAGES.assigneeInvalid })
      .superRefine((val, ctx) => {
        if (!UUID_REGEX.test(val.trim())) {
          ctx.addIssue({ code: 'custom', message: TASK_VALIDATION_MESSAGES.assigneeInvalid });
        }
      })
      .transform((val) => val.trim()),
  ])
  .optional();

const commentBodySchema = requiredStringField(
  TASK_VALIDATION_MESSAGES.commentRequired,
  TASK_VALIDATION_MESSAGES.commentType
)
  .superRefine((val, ctx) => {
    if (!isWellFormedUnicode(val) || val.includes('\0')) {
      ctx.addIssue({ code: 'custom', message: TASK_VALIDATION_MESSAGES.commentInvalidChars });
      return;
    }
    const len = countUnicodeCodePoints(val.trim());
    if (len < 1 || len > 2000) {
      ctx.addIssue({ code: 'custom', message: TASK_VALIDATION_MESSAGES.commentLength });
    }
  })
  .transform((val) => val.trim());

export const createTaskSchema = wrapStrictPlainObjectSchema(
  z.strictObject({
    title: taskTitleSchema,
    description: optionalTaskDescriptionSchema,
    priority: z
      .enum(Object.values(Priority), { error: TASK_VALIDATION_MESSAGES.priorityInvalid })
      .optional()
      .default(Priority.MEDIUM),
    dueDate: optionalDueDateSchema,
    assigneeMembershipId: optionalAssigneeSchema,
  }),
  TASK_VALIDATION_MESSAGES.rootPlainObject
);

export const updateTaskSchema = wrapStrictPlainObjectSchema(
  z
    .strictObject({
      title: taskTitleSchema.optional(),
      description: optionalTaskDescriptionSchema,
      priority: z
        .enum(Object.values(Priority), { error: TASK_VALIDATION_MESSAGES.priorityInvalid })
        .optional(),
      dueDate: optionalDueDateSchema,
      assigneeMembershipId: optionalAssigneeSchema,
    })
    .superRefine((data, ctx) => {
      if (!Object.values(data).some((v) => v !== undefined)) {
        ctx.addIssue({ code: 'custom', message: TASK_VALIDATION_MESSAGES.updateEmpty });
      }
    }),
  TASK_VALIDATION_MESSAGES.rootPlainObject
);

export const transitionTaskSchema = wrapStrictPlainObjectSchema(
  z.strictObject({
    status: z.enum(Object.values(TaskStatus), {
      error: (issue) =>
        issue.input === undefined
          ? TASK_VALIDATION_MESSAGES.statusRequired
          : TASK_VALIDATION_MESSAGES.statusInvalid,
    }),
    comment: commentBodySchema.optional(),
  }),
  TASK_VALIDATION_MESSAGES.rootPlainObject
);

export const taskCommentSchema = wrapStrictPlainObjectSchema(
  z.strictObject({
    body: commentBodySchema,
  }),
  TASK_VALIDATION_MESSAGES.rootPlainObject
);
