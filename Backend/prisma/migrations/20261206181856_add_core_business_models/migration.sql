-- CreateEnum
CREATE TYPE "project_status" AS ENUM ('PLANNED', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "task_status" AS ENUM ('TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE');

-- CreateEnum
CREATE TYPE "issue_status" AS ENUM ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED');

-- CreateEnum
CREATE TYPE "incident_status" AS ENUM ('OPEN', 'INVESTIGATING', 'MITIGATED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "priority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "notification_type" AS ENUM ('TASK_ASSIGNED', 'TASK_REVIEW_REQUESTED', 'TASK_APPROVED', 'TASK_COMMENTED', 'PROJECT_MEMBER_ADDED', 'ISSUE_ASSIGNED', 'INCIDENT_ASSIGNED', 'GENERAL');

-- CreateEnum
CREATE TYPE "activity_entity_type" AS ENUM ('ORGANIZATION', 'PROJECT', 'PROJECT_MEMBERSHIP', 'TASK', 'TASK_COMMENT', 'ISSUE', 'INCIDENT');

-- CreateTable
CREATE TABLE "projects" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "description" TEXT,
    "status" "project_status" NOT NULL DEFAULT 'PLANNED',
    "start_date" TIMESTAMPTZ(6),
    "due_date" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "archived_at" TIMESTAMPTZ(6),
    "created_by_membership_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_memberships" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "role" "membership_role" NOT NULL,
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "project_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tasks" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "status" "task_status" NOT NULL DEFAULT 'TODO',
    "priority" "priority" NOT NULL DEFAULT 'MEDIUM',
    "due_date" TIMESTAMPTZ(6),
    "created_by_membership_id" UUID NOT NULL,
    "assignee_membership_id" UUID,
    "submitted_for_review_by_membership_id" UUID,
    "submitted_for_review_at" TIMESTAMPTZ(6),
    "approved_by_membership_id" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_comments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "author_membership_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "task_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "issues" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID,
    "title" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "status" "issue_status" NOT NULL DEFAULT 'OPEN',
    "priority" "priority" NOT NULL DEFAULT 'MEDIUM',
    "reporter_membership_id" UUID NOT NULL,
    "assignee_membership_id" UUID,
    "resolved_at" TIMESTAMPTZ(6),
    "closed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "issues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "incidents" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID,
    "title" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "status" "incident_status" NOT NULL DEFAULT 'OPEN',
    "priority" "priority" NOT NULL DEFAULT 'HIGH',
    "reporter_membership_id" UUID NOT NULL,
    "commander_membership_id" UUID,
    "mitigated_at" TIMESTAMPTZ(6),
    "resolved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "incidents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "recipient_membership_id" UUID NOT NULL,
    "type" "notification_type" NOT NULL DEFAULT 'GENERAL',
    "title" VARCHAR(160) NOT NULL,
    "message" VARCHAR(500) NOT NULL,
    "entity_type" "activity_entity_type",
    "entity_id" UUID,
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_logs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID,
    "actor_membership_id" UUID,
    "entity_type" "activity_entity_type" NOT NULL,
    "entity_id" UUID NOT NULL,
    "action" VARCHAR(64) NOT NULL,
    "summary" VARCHAR(300) NOT NULL,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activity_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_projects_org_status" ON "projects"("organization_id", "status");

-- CreateIndex
CREATE INDEX "idx_projects_org_due_date" ON "projects"("organization_id", "due_date");

-- CreateIndex
CREATE INDEX "idx_projects_created_by" ON "projects"("created_by_membership_id", "organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_projects_id_organization" ON "projects"("id", "organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_projects_org_code" ON "projects"("organization_id", "code");

-- CreateIndex
CREATE INDEX "idx_project_memberships_org_member" ON "project_memberships"("organization_id", "membership_id");

-- CreateIndex
CREATE INDEX "idx_project_memberships_project_role" ON "project_memberships"("project_id", "role");

-- CreateIndex
CREATE UNIQUE INDEX "uq_project_memberships_project_member" ON "project_memberships"("project_id", "membership_id");

-- CreateIndex
CREATE INDEX "idx_tasks_org_proj_status" ON "tasks"("organization_id", "project_id", "status");

-- CreateIndex
CREATE INDEX "idx_tasks_org_assignee_status" ON "tasks"("organization_id", "assignee_membership_id", "status");

-- CreateIndex
CREATE INDEX "idx_tasks_org_due_date" ON "tasks"("organization_id", "due_date");

-- CreateIndex
CREATE UNIQUE INDEX "uq_tasks_id_organization" ON "tasks"("id", "organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_tasks_id_project_organization" ON "tasks"("id", "project_id", "organization_id");

-- CreateIndex
CREATE INDEX "idx_task_comments_task_created" ON "task_comments"("task_id", "created_at");

-- CreateIndex
CREATE INDEX "idx_task_comments_org_author" ON "task_comments"("organization_id", "author_membership_id");

-- CreateIndex
CREATE INDEX "idx_issues_org_status" ON "issues"("organization_id", "status");

-- CreateIndex
CREATE INDEX "idx_issues_org_proj_status" ON "issues"("organization_id", "project_id", "status");

-- CreateIndex
CREATE INDEX "idx_issues_org_assignee" ON "issues"("organization_id", "assignee_membership_id");

-- CreateIndex
CREATE INDEX "idx_incidents_org_status" ON "incidents"("organization_id", "status");

-- CreateIndex
CREATE INDEX "idx_incidents_org_priority_status" ON "incidents"("organization_id", "priority", "status");

-- CreateIndex
CREATE INDEX "idx_incidents_org_project" ON "incidents"("organization_id", "project_id");

-- CreateIndex
CREATE INDEX "idx_notifications_org_recipient_read" ON "notifications"("organization_id", "recipient_membership_id", "read_at", "created_at");

-- CreateIndex
CREATE INDEX "idx_activity_logs_org_created" ON "activity_logs"("organization_id", "created_at");

-- CreateIndex
CREATE INDEX "idx_activity_logs_project_created" ON "activity_logs"("project_id", "created_at");

-- CreateIndex
CREATE INDEX "idx_activity_logs_entity" ON "activity_logs"("entity_type", "entity_id", "created_at");

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_created_by_membership_id_organization_id_fkey" FOREIGN KEY ("created_by_membership_id", "organization_id") REFERENCES "memberships"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_memberships" ADD CONSTRAINT "project_memberships_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_memberships" ADD CONSTRAINT "project_memberships_project_id_organization_id_fkey" FOREIGN KEY ("project_id", "organization_id") REFERENCES "projects"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_memberships" ADD CONSTRAINT "project_memberships_membership_id_organization_id_fkey" FOREIGN KEY ("membership_id", "organization_id") REFERENCES "memberships"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_project_id_organization_id_fkey" FOREIGN KEY ("project_id", "organization_id") REFERENCES "projects"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_created_by_membership_id_organization_id_fkey" FOREIGN KEY ("created_by_membership_id", "organization_id") REFERENCES "memberships"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_assignee_membership_id_organization_id_fkey" FOREIGN KEY ("assignee_membership_id", "organization_id") REFERENCES "memberships"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_submitted_for_review_by_membership_id_organization_i_fkey" FOREIGN KEY ("submitted_for_review_by_membership_id", "organization_id") REFERENCES "memberships"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_approved_by_membership_id_organization_id_fkey" FOREIGN KEY ("approved_by_membership_id", "organization_id") REFERENCES "memberships"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_comments" ADD CONSTRAINT "task_comments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_comments" ADD CONSTRAINT "task_comments_task_id_project_id_organization_id_fkey" FOREIGN KEY ("task_id", "project_id", "organization_id") REFERENCES "tasks"("id", "project_id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_comments" ADD CONSTRAINT "task_comments_author_membership_id_organization_id_fkey" FOREIGN KEY ("author_membership_id", "organization_id") REFERENCES "memberships"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issues" ADD CONSTRAINT "issues_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issues" ADD CONSTRAINT "issues_project_id_organization_id_fkey" FOREIGN KEY ("project_id", "organization_id") REFERENCES "projects"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issues" ADD CONSTRAINT "issues_reporter_membership_id_organization_id_fkey" FOREIGN KEY ("reporter_membership_id", "organization_id") REFERENCES "memberships"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issues" ADD CONSTRAINT "issues_assignee_membership_id_organization_id_fkey" FOREIGN KEY ("assignee_membership_id", "organization_id") REFERENCES "memberships"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_project_id_organization_id_fkey" FOREIGN KEY ("project_id", "organization_id") REFERENCES "projects"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_reporter_membership_id_organization_id_fkey" FOREIGN KEY ("reporter_membership_id", "organization_id") REFERENCES "memberships"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_commander_membership_id_organization_id_fkey" FOREIGN KEY ("commander_membership_id", "organization_id") REFERENCES "memberships"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipient_membership_id_organization_id_fkey" FOREIGN KEY ("recipient_membership_id", "organization_id") REFERENCES "memberships"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_project_id_organization_id_fkey" FOREIGN KEY ("project_id", "organization_id") REFERENCES "projects"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_actor_membership_id_organization_id_fkey" FOREIGN KEY ("actor_membership_id", "organization_id") REFERENCES "memberships"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Custom PostgreSQL Constraints & Business Integrity Invariants

-- Project naming, uppercase project code key, date ordering, and archival consistency
ALTER TABLE "projects" ADD CONSTRAINT "chk_projects_name_nonempty" CHECK ("name" ~ '[^[:space:]]');
ALTER TABLE "projects" ADD CONSTRAINT "chk_projects_code_format" CHECK ("code" ~ '^[A-Z0-9][A-Z0-9_-]{1,19}$');
ALTER TABLE "projects" ADD CONSTRAINT "chk_projects_dates_order" CHECK ("due_date" IS NULL OR "start_date" IS NULL OR "due_date" >= "start_date");
ALTER TABLE "projects" ADD CONSTRAINT "chk_projects_archived_consistency" CHECK (
    ("status" = 'ARCHIVED' AND "archived_at" IS NOT NULL) OR
    ("status" != 'ARCHIVED' AND "archived_at" IS NULL)
);

-- Task invariants: non-empty title, lifecycle completion consistency, and DB-level anti-self-approval
ALTER TABLE "tasks" ADD CONSTRAINT "chk_tasks_title_nonempty" CHECK ("title" ~ '[^[:space:]]');
ALTER TABLE "tasks" ADD CONSTRAINT "chk_tasks_done_completed_at" CHECK (
    ("status" = 'DONE' AND "completed_at" IS NOT NULL) OR
    ("status" != 'DONE' AND "completed_at" IS NULL)
);
ALTER TABLE "tasks" ADD CONSTRAINT "chk_tasks_no_self_approval" CHECK (
    "approved_by_membership_id" IS NULL OR
    "assignee_membership_id" IS NULL OR
    "approved_by_membership_id" != "assignee_membership_id"
);
ALTER TABLE "tasks" ADD CONSTRAINT "chk_tasks_no_self_submitter_approval" CHECK (
    "approved_by_membership_id" IS NULL OR
    "submitted_for_review_by_membership_id" IS NULL OR
    "approved_by_membership_id" != "submitted_for_review_by_membership_id"
);

-- Non-empty textual content on comments, issues, incidents, notifications, and activity logs
ALTER TABLE "task_comments" ADD CONSTRAINT "chk_task_comments_body_nonempty" CHECK ("body" ~ '[^[:space:]]');
ALTER TABLE "issues" ADD CONSTRAINT "chk_issues_title_nonempty" CHECK ("title" ~ '[^[:space:]]');
ALTER TABLE "incidents" ADD CONSTRAINT "chk_incidents_title_nonempty" CHECK ("title" ~ '[^[:space:]]');
ALTER TABLE "notifications" ADD CONSTRAINT "chk_notifications_nonempty" CHECK ("title" ~ '[^[:space:]]' AND "message" ~ '[^[:space:]]');
ALTER TABLE "activity_logs" ADD CONSTRAINT "chk_activity_logs_nonempty" CHECK ("action" ~ '[^[:space:]]' AND "summary" ~ '[^[:space:]]');
