import { CONFIG } from '@/config';
import ReleasePluginManager from '@/core/pluginManager/ReleasePluginManager';
import {
  connectToDatabase,
  disconnectFromDatabase,
} from '@/core/services/data';
import { logger } from '@/core/services/logger';
import { setStartupComplete } from '@/core/services/startup';
import { loadUserIdentityResolvers } from '@/core/services/userIdentity';
import { fillReleaseConfigProjectPaths } from '@/release/commands/config/utils/fillReleaseConfigProjectPaths';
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
        await ReleasePluginManager.loadInstalledReleaseManagers();
        // Before the waiting releases resume: they read their configuration.
        await importReleaseConfigs(projectsConfig);
      } catch (error) {
        reject(
          new Error(
            `Unable to load the release managers or to import the release configuration file: ${
              (error as Error).stack ?? error
            }`,
          ),
        );
        return;
      }
      if (!CONFIG.releaseConfigSearch) {
        logger.info(
          'The search of release configurations is off. To turn it on, set the Options Load URL of the Slack application to the URL of its interactivity requests, then set RELEASE_CONFIG_SEARCH=true.',
        );
      }
      setStartupComplete(true);
      logger.info(`Homer started on port ${PORT}.`);
      // Promise ignored on purpose: a path is a label, the start does not wait.
      fillReleaseConfigProjectPaths().catch((error) => logger.error(error));
      waitForNonReadyReleases(); // Promise ignored on purpose
      resolve(async () => {
        setStartupComplete(false);
        await new Promise<void>((r) => {
          server.close(() => r());
        });
        await disconnectFromDatabase();
      });
    });
  });
}
