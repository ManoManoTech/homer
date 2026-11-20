import type { Migration } from '@/core/services/migrator';

/**
 * Release configurations, one row per project. GitLab and GitHub project ids
 * collide, so the key is (repoProvider, projectId).
 */
export const up: Migration = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query(
      `CREATE TABLE IF NOT EXISTS "ReleaseConfigs" (
        "id" SERIAL PRIMARY KEY,
        "createdBy" VARCHAR(255) NOT NULL,
        "description" TEXT,
        "hasReleasePipeline" BOOLEAN NOT NULL DEFAULT TRUE,
        "notificationChannelIds" TEXT NOT NULL,
        "projectId" BIGINT NOT NULL,
        "projectPath" VARCHAR(255),
        "repoProvider" VARCHAR(255) NOT NULL,
        "releaseChannelId" VARCHAR(255) NOT NULL,
        "releaseManager" VARCHAR(255) NOT NULL,
        "releaseTagManager" VARCHAR(255),
        "updatedBy" VARCHAR(255) NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL,
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL
      )`,
      { transaction },
    );
    await queryInterface.sequelize.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "ReleaseConfigs_repoProvider_projectId_key"
        ON "ReleaseConfigs" ("repoProvider", "projectId")`,
      { transaction },
    );
  });
};

export const down: Migration = async ({ context: queryInterface }) => {
  await queryInterface.dropTable('ReleaseConfigs');
};
