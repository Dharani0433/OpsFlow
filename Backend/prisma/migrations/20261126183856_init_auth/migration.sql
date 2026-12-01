-- CreateEnum
CREATE TYPE "membership_role" AS ENUM ('OWNER', 'PROJECT_MANAGER', 'TEAM_LEAD', 'DEVELOPER');

-- CreateEnum
CREATE TYPE "membership_status" AS ENUM ('ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "auth_token_type" AS ENUM ('EMAIL_VERIFICATION', 'PASSWORD_RESET');

-- CreateEnum
CREATE TYPE "invitation_status" AS ENUM ('PENDING', 'ACCEPTED', 'REVOKED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "full_name" VARCHAR(100) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "password_hash" TEXT NOT NULL,
    "email_verified_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organizations" (
    "id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "slug" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "memberships" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "role" "membership_role" NOT NULL,
    "status" "membership_status" NOT NULL DEFAULT 'ACTIVE',
    "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" VARCHAR(255) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "last_used_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" VARCHAR(255) NOT NULL,
    "type" "auth_token_type" NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "used_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invitations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "invited_by_membership_id" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "role" "membership_role" NOT NULL,
    "token_hash" VARCHAR(255) NOT NULL,
    "status" "invitation_status" NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "accepted_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "uq_users_email" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "uq_organizations_slug" ON "organizations"("slug");

-- CreateIndex
CREATE INDEX "idx_memberships_org_status" ON "memberships"("organization_id", "status");

-- CreateIndex
CREATE INDEX "idx_memberships_org_role" ON "memberships"("organization_id", "role");

-- CreateIndex
CREATE UNIQUE INDEX "uq_memberships_user_organization" ON "memberships"("user_id", "organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_memberships_id_organization" ON "memberships"("id", "organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_sessions_token_hash" ON "sessions"("token_hash");

-- CreateIndex
CREATE INDEX "idx_sessions_user_expires" ON "sessions"("user_id", "expires_at");

-- CreateIndex
CREATE INDEX "idx_sessions_expires_at" ON "sessions"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "uq_auth_tokens_token_hash" ON "auth_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "idx_auth_tokens_user_type_expires" ON "auth_tokens"("user_id", "type", "expires_at");

-- CreateIndex
CREATE INDEX "idx_auth_tokens_expires_at" ON "auth_tokens"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "uq_invitations_token_hash" ON "invitations"("token_hash");

-- CreateIndex
CREATE INDEX "idx_invitations_org_status" ON "invitations"("organization_id", "status");

-- CreateIndex
CREATE INDEX "idx_invitations_email_status" ON "invitations"("email", "status");

-- CreateIndex
CREATE INDEX "idx_invitations_expires_at" ON "invitations"("expires_at");

-- CreateIndex
CREATE INDEX "idx_invitations_invited_by_membership" ON "invitations"("invited_by_membership_id", "organization_id");

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_invited_by_membership_id_organization_id_fkey" FOREIGN KEY ("invited_by_membership_id", "organization_id") REFERENCES "memberships"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Custom PostgreSQL Constraints & Security Invariants

-- Canonical lowercase email storage
ALTER TABLE "users" ADD CONSTRAINT "chk_users_email_lowercase" CHECK ("email" = LOWER("email"));
ALTER TABLE "invitations" ADD CONSTRAINT "chk_invitations_email_lowercase" CHECK ("email" = LOWER("email"));

-- Canonical lowercase organization slugs and format
ALTER TABLE "organizations" ADD CONSTRAINT "chk_organizations_slug_lowercase" CHECK ("slug" = LOWER("slug"));
ALTER TABLE "organizations" ADD CONSTRAINT "chk_organizations_slug_format" CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length("slug") >= 2 AND length("slug") <= 100);

-- Nonempty user and organization names (disallowing whitespace-only)
ALTER TABLE "users" ADD CONSTRAINT "chk_users_full_name_nonempty" CHECK ("full_name" ~ '[^[:space:]]');
ALTER TABLE "organizations" ADD CONSTRAINT "chk_organizations_name_nonempty" CHECK ("name" ~ '[^[:space:]]');

-- Expiration timestamps later than creation timestamps
ALTER TABLE "sessions" ADD CONSTRAINT "chk_sessions_expiration" CHECK ("expires_at" > "created_at");
ALTER TABLE "auth_tokens" ADD CONSTRAINT "chk_auth_tokens_expiration" CHECK ("expires_at" > "created_at");
ALTER TABLE "invitations" ADD CONSTRAINT "chk_invitations_expiration" CHECK ("expires_at" > "created_at");

-- Invitation status and timestamp consistency with lifecycle ordering
ALTER TABLE "invitations" ADD CONSTRAINT "chk_invitations_status_timestamps" CHECK (
    ("status" = 'PENDING' AND "accepted_at" IS NULL AND "revoked_at" IS NULL) OR
    ("status" = 'ACCEPTED' AND "accepted_at" IS NOT NULL AND "revoked_at" IS NULL AND "accepted_at" >= "created_at" AND "accepted_at" < "expires_at") OR
    ("status" = 'REVOKED' AND "revoked_at" IS NOT NULL AND "accepted_at" IS NULL AND "revoked_at" >= "created_at")
);

-- Prevention of OWNER role assignment through invitations
ALTER TABLE "invitations" ADD CONSTRAINT "chk_invitations_no_owner" CHECK ("role" != 'OWNER');

-- Consistent lowercase SHA-256 hexadecimal token hash format
ALTER TABLE "sessions" ADD CONSTRAINT "chk_sessions_token_hash_format" CHECK ("token_hash" ~ '^[a-f0-9]{64}$');
ALTER TABLE "auth_tokens" ADD CONSTRAINT "chk_auth_tokens_token_hash_format" CHECK ("token_hash" ~ '^[a-f0-9]{64}$');
ALTER TABLE "invitations" ADD CONSTRAINT "chk_invitations_token_hash_format" CHECK ("token_hash" ~ '^[a-f0-9]{64}$');

-- Pending invitation partial unique index
CREATE UNIQUE INDEX "uq_invitations_pending"
ON "invitations" ("organization_id", "email")
WHERE "status" = 'PENDING';
