-- CreateEnum
CREATE TYPE "oauth_provider" AS ENUM ('GOOGLE');

-- CreateEnum
CREATE TYPE "oauth_challenge_purpose" AS ENUM ('OAUTH_LOGIN', 'OAUTH_REGISTER', 'OAUTH_INVITATION', 'OAUTH_LINK_AUTHENTICATED', 'OAUTH_REAUTH', 'PENDING_LINK_EXISTING_ACCOUNT', 'PENDING_REGISTER_ORG', 'PENDING_ACCEPT_INVITE_NEW_USER', 'PENDING_LINK_FOR_INVITE');

-- AlterTable
ALTER TABLE "sessions" ADD COLUMN     "reauthenticated_at" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "users" ALTER COLUMN "password_hash" DROP NOT NULL;

-- CreateTable
CREATE TABLE "external_identities" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" "oauth_provider" NOT NULL,
    "provider_subject" VARCHAR(255) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "email_authority" BOOLEAN NOT NULL DEFAULT false,
    "last_used_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "external_identities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "oauth_challenges" (
    "id" UUID NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "browser_nonce_hash" VARCHAR(64) NOT NULL,
    "purpose" "oauth_challenge_purpose" NOT NULL,
    "code_verifier" VARCHAR(128),
    "nonce_hash" VARCHAR(64),
    "redirect_path" VARCHAR(512),
    "remember_me" BOOLEAN NOT NULL DEFAULT false,
    "target_user_id" UUID,
    "target_session_id" UUID,
    "invitation_id" UUID,
    "google_subject" VARCHAR(255),
    "google_email" VARCHAR(254),
    "google_name" VARCHAR(100),
    "email_authority" BOOLEAN NOT NULL DEFAULT false,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "used_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oauth_challenges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_external_identities_email" ON "external_identities"("email");

-- CreateIndex
CREATE UNIQUE INDEX "uq_external_identities_provider_subject" ON "external_identities"("provider", "provider_subject");

-- CreateIndex
CREATE UNIQUE INDEX "uq_external_identities_user_provider" ON "external_identities"("user_id", "provider");

-- CreateIndex
CREATE UNIQUE INDEX "uq_oauth_challenges_token_hash" ON "oauth_challenges"("token_hash");

-- CreateIndex
CREATE INDEX "idx_oauth_challenges_expires_at" ON "oauth_challenges"("expires_at");

-- CreateIndex
CREATE INDEX "idx_oauth_challenges_target_user" ON "oauth_challenges"("target_user_id");

-- AddForeignKey
ALTER TABLE "external_identities" ADD CONSTRAINT "external_identities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oauth_challenges" ADD CONSTRAINT "oauth_challenges_target_user_id_fkey" FOREIGN KEY ("target_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oauth_challenges" ADD CONSTRAINT "oauth_challenges_target_session_id_fkey" FOREIGN KEY ("target_session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oauth_challenges" ADD CONSTRAINT "oauth_challenges_invitation_id_fkey" FOREIGN KEY ("invitation_id") REFERENCES "invitations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Custom PostgreSQL Constraints & Security Invariants
ALTER TABLE "external_identities" ADD CONSTRAINT "chk_external_identities_email_lowercase" CHECK ("email" = LOWER("email"));
ALTER TABLE "external_identities" ADD CONSTRAINT "chk_external_identities_subject_nonempty" CHECK ("provider_subject" ~ '[^[:space:]]');

ALTER TABLE "oauth_challenges" ADD CONSTRAINT "chk_oauth_challenges_token_hash_format" CHECK ("token_hash" ~ '^[a-f0-9]{64}$');
ALTER TABLE "oauth_challenges" ADD CONSTRAINT "chk_oauth_challenges_browser_nonce_hash_format" CHECK ("browser_nonce_hash" ~ '^[a-f0-9]{64}$');
ALTER TABLE "oauth_challenges" ADD CONSTRAINT "chk_oauth_challenges_nonce_hash_format" CHECK ("nonce_hash" IS NULL OR "nonce_hash" ~ '^[a-f0-9]{64}$');
ALTER TABLE "oauth_challenges" ADD CONSTRAINT "chk_oauth_challenges_expiration" CHECK ("expires_at" > "created_at");
ALTER TABLE "oauth_challenges" ADD CONSTRAINT "chk_oauth_challenges_google_email_lowercase" CHECK ("google_email" IS NULL OR "google_email" = LOWER("google_email"));
