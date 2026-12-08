import { z } from 'zod';
import { MembershipRole, MembershipStatus } from '@prisma/client';
import { createValidationPolicy } from '../middleware/validateRequest.js';
import { wrapStrictPlainObjectSchema } from './registration.validator.js';

export const TEAM_UPDATABLE_ROLES = Object.freeze([
  MembershipRole.PROJECT_MANAGER,
  MembershipRole.TEAM_LEAD,
  MembershipRole.DEVELOPER,
]);

export const TEAM_VALIDATION_MESSAGES = Object.freeze({
  summary: 'Please check the member update details.',
  rootPlainObject: 'Member update payload must be a plain JSON object.',
  updateEmpty: 'At least one field (role or status) must be provided.',
  roleOwnerForbidden: 'Cannot assign the OWNER role through membership updates.',
  roleInvalid: 'Role must be PROJECT_MANAGER, TEAM_LEAD, or DEVELOPER.',
  statusInvalid: 'Status must be ACTIVE or SUSPENDED.',
});

export const UPDATE_TEAM_MEMBER_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: TEAM_VALIDATION_MESSAGES.summary,
  allowedFields: ['role', 'status'],
  allowedFieldMessages: {
    role: [
      TEAM_VALIDATION_MESSAGES.roleOwnerForbidden,
      TEAM_VALIDATION_MESSAGES.roleInvalid,
    ],
    status: [TEAM_VALIDATION_MESSAGES.statusInvalid],
  },
  allowedRootMessages: [
    TEAM_VALIDATION_MESSAGES.rootPlainObject,
    TEAM_VALIDATION_MESSAGES.updateEmpty,
  ],
});

export const updateTeamMemberSchema = wrapStrictPlainObjectSchema(
  z
    .strictObject({
      role: z
        .string({ error: TEAM_VALIDATION_MESSAGES.roleInvalid })
        .trim()
        .superRefine((val, ctx) => {
          if (val === MembershipRole.OWNER) {
            ctx.addIssue({
              code: 'custom',
              message: TEAM_VALIDATION_MESSAGES.roleOwnerForbidden,
            });
            return;
          }
          if (!TEAM_UPDATABLE_ROLES.includes(val)) {
            ctx.addIssue({
              code: 'custom',
              message: TEAM_VALIDATION_MESSAGES.roleInvalid,
            });
          }
        })
        .optional(),
      status: z
        .enum([MembershipStatus.ACTIVE, MembershipStatus.SUSPENDED], {
          error: TEAM_VALIDATION_MESSAGES.statusInvalid,
        })
        .optional(),
    })
    .superRefine((data, ctx) => {
      if (data.role === undefined && data.status === undefined) {
        ctx.addIssue({
          code: 'custom',
          message: TEAM_VALIDATION_MESSAGES.updateEmpty,
        });
      }
    }),
  TEAM_VALIDATION_MESSAGES.rootPlainObject
);
