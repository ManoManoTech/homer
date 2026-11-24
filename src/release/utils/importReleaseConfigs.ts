import ReleasePluginManager from '@/core/pluginManager/ReleasePluginManager';
import {
  createReleaseConfig,
  hasReleaseConfigs,
  withAdvisoryLock,
} from '@/core/services/data';
import { logger } from '@/core/services/logger';
import { DEFAULT_PROVIDER } from '@/core/typings/Provider';
import { validateProjectReleaseConfig } from './configBuilder';

const IMPORT_AUTHOR = 'projects.json';

/**
 * Copies the release configurations of a `projects.json` file into the
 * database, only when the database has none: a later import would bring back
 * the configurations that users removed.
 *
 * @returns the number of copied configurations.
 */
export async function importReleaseConfigs(file: unknown): Promise<number> {
  if (!validateProjectReleaseConfig(file)) {
    logger.error(
      { errors: validateProjectReleaseConfig.errors },
      'The release configuration file is not valid: nothing is imported.',
    );
    return 0;
  }
  const installedReleaseManagers =
    await ReleasePluginManager.listInstalledReleaseManagers();

  // The lock stops two instances that start together from both importing.
  return withAdvisoryLock('release-config-import', async (transaction) => {
    if (await hasReleaseConfigs(transaction)) {
      return 0;
    }
    const importedProjects = new Set<string>();

    for (const { provider = DEFAULT_PROVIDER, ...project } of file.projects) {
      const { projectId, releaseManager, releaseTagManager } = project;
      const projectKey = `${provider}:${projectId}`;

      if (importedProjects.has(projectKey)) {
        logger.warn(
          `Release configuration import: ${provider} project ${projectId} is in the file more than once. Only its first entry is imported.`,
        );
        continue;
      }
      if (!installedReleaseManagers.includes(releaseManager)) {
        logger.warn(
          `Release configuration import: the release manager "${releaseManager}" of ${provider} project ${projectId} is not installed.`,
        );
      }
      if (
        releaseTagManager !== undefined &&
        ReleasePluginManager.getReleaseTagManager(releaseTagManager) ===
          undefined
      ) {
        logger.warn(
          `Release configuration import: the release tag manager "${releaseTagManager}" of ${provider} project ${projectId} does not exist.`,
        );
      }
      await createReleaseConfig(
        {
          ...project,
          createdBy: IMPORT_AUTHOR,
          hasReleasePipeline: project.hasReleasePipeline ?? true,
          provider,
          updatedBy: IMPORT_AUTHOR,
        },
        transaction,
      );
      importedProjects.add(projectKey);
    }
    logger.info(
      `Imported ${importedProjects.size} release configuration(s) from ${IMPORT_AUTHOR}. The file is not read again.`,
    );
    return importedProjects.size;
  });
}
