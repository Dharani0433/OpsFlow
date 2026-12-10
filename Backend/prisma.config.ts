import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // Prefer DIRECT_DATABASE_URL for controlled CLI migrations (e.g. Neon direct endpoint),
    // falling back to pooled/runtime DATABASE_URL when not separately supplied.
    url: process.env["DIRECT_DATABASE_URL"] || process.env["DATABASE_URL"],
    shadowDatabaseUrl: process.env["SHADOW_DATABASE_URL"] || undefined,
  },
});
