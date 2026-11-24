import { CONFIG } from '@/config';
import {
  connectToDatabase,
  disconnectFromDatabase,
} from '@/core/services/data';
import { logger } from '@/core/services/logger';
import { loadUserIdentityResolvers } from '@/core/services/userIdentity';
import { waitForNonReadyReleases } from '@/release/commands/create/utils/waitForNonReadyReleases';
import { importReleaseConfigs } from '@/release/utils/importReleaseConfigs';
import projectsConfig from '@root/config/homer/projects.json';
import { app } from './app';

const PORT = 3000;

export async function start(): Promise<() => Promise<void>> {
  await loadUserIdentityResolvers(
    CONFIG.userIdentityResolvers
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean),
  );

  return new Promise((resolve, reject) => {
    const server = app.listen(PORT, async () => {
      try {
        await connectToDatabase();
      } catch (error) {
        reject(
          new Error(
            `Unable to connect to the database: ${
              (error as Error).stack ?? error
            }`,
          ),
        );
        return;
      }
      try {
        // Before the waiting releases resume: they read their configuration.
        await importReleaseConfigs(projectsConfig);
      } catch (error) {
        reject(
          new Error(
            `Unable to import the release configuration file: ${
              (error as Error).stack ?? error
            }`,
          ),
        );
        return;
      }
      logger.info(`Homer started on port ${PORT}.`);
      waitForNonReadyReleases(); // Promise ignored on purpose
      resolve(async () => {
        await new Promise<void>((r) => {
          server.close(() => r());
        });
        await disconnectFromDatabase();
      });
    });
  });
}
