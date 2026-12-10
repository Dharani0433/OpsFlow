-- CreateTable
CREATE TABLE "rate_limit_entries" (
    "key_hash" VARCHAR(64) NOT NULL,
    "policy" VARCHAR(64) NOT NULL,
    "hits" INTEGER NOT NULL DEFAULT 0,
    "reset_time" TIMESTAMPTZ(6) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "rate_limit_entries_pkey" PRIMARY KEY ("key_hash")
);

-- CreateIndex
CREATE INDEX "idx_rate_limit_entries_reset_time" ON "rate_limit_entries"("reset_time");

-- CreateIndex
CREATE INDEX "idx_rate_limit_entries_policy_reset" ON "rate_limit_entries"("policy", "reset_time");
