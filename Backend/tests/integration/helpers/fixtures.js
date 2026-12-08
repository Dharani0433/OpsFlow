import crypto from 'crypto';
import { trackRecord } from './cleanup.js';

/**
 * Generates a unique 64-character lowercase hexadecimal SHA-256 token hash.
 * Complies with chk_*_token_hash_format: ~ '^[a-f0-9]{64}$'.
 */
export function generateTokenHash() {
  return crypto.randomBytes(32).toString('hex').toLowerCase();
}

/**
 * Generates a clearly marked synthetic password hash placeholder.
 * Strictly avoids invoking actual cryptographic hashing algorithms in test fixtures.
 */
export function generateSyntheticPasswordHash() {
  return '$argon2id$v=19$m=65536,t=3,p=4$synthetic_test_salt$synthetic_test_hash';
}

/**
 * Generates a unique lowercase string token for test identifiers.
 */
function uniqueSuffix() {
  return `${Date.now()}-${crypto.randomBytes(4).toString('hex').toLowerCase()}`;
}

/**
 * Factory for creating a persistent User fixture in opsflow_test.
 * Complies with:
 * - full_name: VARCHAR(100), non-empty (chk_users_full_name_nonempty)
 * - email: VARCHAR(254), lowercase (chk_users_email_lowercase), reserved @example.test domain
 * - password_hash: TEXT, synthetic placeholder
 */
export async function createUserFixture(prisma, overrides = {}) {
  const suffix = uniqueSuffix();
  const data = {
    fullName: overrides.fullName || `Test User ${suffix}`,
    email: (overrides.email || `user-${suffix}@example.test`).toLowerCase(),
    passwordHash: overrides.passwordHash || generateSyntheticPasswordHash(),
    emailVerifiedAt: overrides.emailVerifiedAt !== undefined ? overrides.emailVerifiedAt : null,
    ...overrides,
  };

  // Ensure email is lowercase
  data.email = data.email.toLowerCase();

  const user = await prisma.user.create({ data });
  trackRecord('users', user.id);
  return user;
}

/**
 * Factory for creating a persistent Organization fixture in opsflow_test.
 * Complies with:
 * - name: VARCHAR(150), non-empty (chk_organizations_name_nonempty)
 * - slug: VARCHAR(100), lowercase, format ^[a-z0-9]+(-[a-z0-9]+)*$ (chk_organizations_slug_*)
 */
export async function createOrganizationFixture(prisma, overrides = {}) {
  const suffix = uniqueSuffix();
  const data = {
    name: overrides.name || `Acme Corp ${suffix}`,
    slug: (overrides.slug || `acme-${suffix}`).toLowerCase(),
    ...overrides,
  };

  // Ensure slug is lowercase
  data.slug = data.slug.toLowerCase();

  const org = await prisma.organization.create({ data });
  trackRecord('organizations', org.id);
  return org;
}

/**
 * Factory for creating a persistent Membership fixture in opsflow_test.
 * Complies with:
 * - Foreign keys to users and organizations
 * - Role: MembershipRole enum (OWNER, PROJECT_MANAGER, TEAM_LEAD, DEVELOPER)
 * - Status: MembershipStatus enum (ACTIVE, SUSPENDED)
 * - Composite unique constraints [userId, organizationId] and [id, organizationId]
 */
export async function createMembershipFixture(prisma, overrides = {}) {
  let userId = overrides.userId;
  if (!userId) {
    const user = await createUserFixture(prisma);
    userId = user.id;
  }

  let organizationId = overrides.organizationId;
  if (!organizationId) {
    const org = await createOrganizationFixture(prisma);
    organizationId = org.id;
  }

  const { userId: _u, organizationId: _o, ...restOverrides } = overrides;

  const data = {
    userId,
    organizationId,
    role: restOverrides.role || 'OWNER',
    status: restOverrides.status || 'ACTIVE',
    ...restOverrides,
  };

  const membership = await prisma.membership.create({ data });
  trackRecord('memberships', membership.id);
  return membership;
}

/**
 * Factory for creating a persistent Session fixture in opsflow_test.
 * Complies with:
 * - tokenHash: 64-char lowercase hex (chk_sessions_token_hash_format)
 * - expiresAt: > created_at (chk_sessions_expiration)
 * - Foreign key to users
 */
export async function createSessionFixture(prisma, overrides = {}) {
  let userId = overrides.userId;
  if (!userId) {
    const user = await createUserFixture(prisma);
    userId = user.id;
  }

  const { userId: _u, ...restOverrides } = overrides;

  const data = {
    userId,
    tokenHash: (restOverrides.tokenHash || generateTokenHash()).toLowerCase(),
    expiresAt: restOverrides.expiresAt || new Date(Date.now() + 24 * 60 * 60 * 1000), // 24 hours
    lastUsedAt: restOverrides.lastUsedAt || new Date(),
    revokedAt: restOverrides.revokedAt !== undefined ? restOverrides.revokedAt : null,
    ...restOverrides,
  };

  const session = await prisma.session.create({ data });
  trackRecord('sessions', session.id);
  return session;
}

/**
 * Factory for creating a persistent AuthToken fixture in opsflow_test.
 * Complies with:
 * - tokenHash: 64-char lowercase hex (chk_auth_tokens_token_hash_format)
 * - type: AuthTokenType enum (EMAIL_VERIFICATION, PASSWORD_RESET)
 * - expiresAt: > created_at (chk_auth_tokens_expiration)
 * - Foreign key to users
 */
export async function createAuthTokenFixture(prisma, overrides = {}) {
  let userId = overrides.userId;
  if (!userId) {
    const user = await createUserFixture(prisma);
    userId = user.id;
  }

  const { userId: _u, ...restOverrides } = overrides;

  const data = {
    userId,
    tokenHash: (restOverrides.tokenHash || generateTokenHash()).toLowerCase(),
    type: restOverrides.type || 'EMAIL_VERIFICATION',
    expiresAt: restOverrides.expiresAt || new Date(Date.now() + 60 * 60 * 1000), // 1 hour
    usedAt: restOverrides.usedAt !== undefined ? restOverrides.usedAt : null,
    revokedAt: restOverrides.revokedAt !== undefined ? restOverrides.revokedAt : null,
    ...restOverrides,
  };

  const token = await prisma.authToken.create({ data });
  trackRecord('authTokens', token.id);
  return token;
}

/**
 * Factory for creating a persistent Invitation fixture in opsflow_test.
 * Complies with:
 * - Composite foreign key [invited_by_membership_id, organization_id] -> memberships[id, organization_id]
 * - role: cannot be OWNER (chk_invitations_no_owner)
 * - email: lowercase @example.test (chk_invitations_email_lowercase)
 * - tokenHash: 64-char lowercase hex (chk_invitations_token_hash_format)
 * - expiresAt: > created_at (chk_invitations_expiration)
 * - Status & timestamps:
 *     PENDING: acceptedAt=null, revokedAt=null
 *     ACCEPTED: acceptedAt!=null, revokedAt=null, acceptedAt >= created_at, acceptedAt < expiresAt
 *     REVOKED: revokedAt!=null, acceptedAt=null, revokedAt >= created_at
 */
export async function createInvitationFixture(prisma, overrides = {}) {
  let organizationId = overrides.organizationId;
  let invitedByMembershipId = overrides.invitedByMembershipId;

  // Ensure inviter membership exists in the same organization
  if (!organizationId || !invitedByMembershipId) {
    const org = await createOrganizationFixture(prisma);
    organizationId = org.id;
    const inviterUser = await createUserFixture(prisma);
    const inviterMembership = await createMembershipFixture(prisma, {
      userId: inviterUser.id,
      organizationId: org.id,
      role: 'OWNER',
    });
    invitedByMembershipId = inviterMembership.id;
  }

  const suffix = uniqueSuffix();
  const { organizationId: _o, invitedByMembershipId: _m, ...restOverrides } = overrides;

  const status = restOverrides.status || 'PENDING';
  const now = Date.now();
  const createdAt = restOverrides.createdAt || (status !== 'PENDING' ? new Date(now - 10000) : undefined);
  let acceptedAt = restOverrides.acceptedAt !== undefined ? restOverrides.acceptedAt : null;
  let revokedAt = restOverrides.revokedAt !== undefined ? restOverrides.revokedAt : null;

  if (status === 'ACCEPTED' && !acceptedAt) {
    acceptedAt = new Date(now - 5000);
  } else if (status === 'REVOKED' && !revokedAt) {
    revokedAt = new Date(now - 5000);
  }

  const data = {
    organizationId,
    invitedByMembershipId,
    email: (restOverrides.email || `invitee-${suffix}@example.test`).toLowerCase(),
    role: restOverrides.role || 'DEVELOPER', // Cannot be OWNER
    tokenHash: (restOverrides.tokenHash || generateTokenHash()).toLowerCase(),
    status,
    expiresAt: restOverrides.expiresAt || new Date(now + 7 * 24 * 60 * 60 * 1000), // 7 days
    acceptedAt,
    revokedAt,
    ...(createdAt ? { createdAt } : {}),
    ...restOverrides,
  };

  // Ensure role is never OWNER (enforced by CHECK constraint)
  if (data.role === 'OWNER') {
    throw new Error('Safety Violation: Invitations cannot be created with OWNER role (chk_invitations_no_owner).');
  }

  const invitation = await prisma.invitation.create({ data });
  trackRecord('invitations', invitation.id);
  return invitation;
}
