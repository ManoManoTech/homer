import { getReleaseConfigs, updateReleaseConfig } from '@/core/services/data';
import { logger } from '@/core/services/logger';
import { getProvider } from '@/core/services/providers/ProviderFactory';
import type { DataReleaseConfig } from '@/core/typings/Data';

/**
 * Stores the path of the projects whose release configuration has none, as
 * the ones imported from the file. One project at a time: this runs at start
 * for every configuration, and must not flood the provider.
 */
export async function fillReleaseConfigProjectPaths(): Promise<void> {
  const releaseConfigs = (await getReleaseConfigs()).filter(
    ({ projectPath }) => !projectPath,
  );

  for (const releaseConfig of releaseConfigs) {
    await refreshReleaseConfigProjectPath(releaseConfig);
  }
}

/**
 * Reads the path of the project again and stores it when it changed, as after
 * a rename. The path is a label: when the provider cannot give it, the stored
 * one stays.
 *
 * @returns the path that is stored after the call.
 */
export async function refreshReleaseConfigProjectPath({
  projectId,
  projectPath,
  provider,
}: DataReleaseConfig): Promise<DataReleaseConfig['projectPath']> {
  try {
    const { path } = await getProvider(provider).fetchProject(projectId);

    if (path !== projectPath) {
      await updateReleaseConfig(projectId, provider, { projectPath: path });
    }
    return path;
  } catch (error) {
    logger.warn(
      error,
      `Cannot read the path of ${provider} project ${projectId} for its release configuration.`,
    );
    return projectPath;
  }
}
