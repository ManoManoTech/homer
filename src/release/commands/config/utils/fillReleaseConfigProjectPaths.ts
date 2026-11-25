import { getReleaseConfigs, updateReleaseConfig } from '@/core/services/data';
import { logger } from '@/core/services/logger';
import { getProvider } from '@/core/services/providers/ProviderFactory';

/**
 * Stores the path of the projects whose release configuration has none, as
 * the ones imported from the file. One project at a time: this runs at start
 * for every configuration, and must not flood the provider.
 */
export async function fillReleaseConfigProjectPaths(): Promise<void> {
  const releaseConfigs = (await getReleaseConfigs()).filter(
    ({ projectPath }) => !projectPath,
  );

  for (const { projectId, provider } of releaseConfigs) {
    try {
      const { path } = await getProvider(provider).fetchProject(projectId);

      await updateReleaseConfig(projectId, provider, { projectPath: path });
    } catch (error) {
      // The path is a label: without it, the project is shown by its id.
      logger.warn(
        error,
        `Cannot read the path of ${provider} project ${projectId} for its release configuration.`,
      );
    }
  }
}
