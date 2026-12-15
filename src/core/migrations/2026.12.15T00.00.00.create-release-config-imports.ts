import type { Migration } from '@/core/services/migrator';

export const up: Migration = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.query(
    `CREATE TABLE IF NOT EXISTS "ReleaseConfigImports" (
      "id" SERIAL PRIMARY KEY,
      "source" VARCHAR(255) NOT NULL,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL
    )`,
  );
};

export const down: Migration = async ({ context: queryInterface }) => {
  await queryInterface.dropTable('ReleaseConfigImports');
};
