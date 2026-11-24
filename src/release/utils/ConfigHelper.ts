import ReleasePluginManager from '@/core/pluginManager/ReleasePluginManager';
import {
  getReleaseConfig,
  getReleaseConfigsByChannelId,
} from '@/core/services/data';
import { logger } from '@/core/services/logger';
import type { DataRelease, DataReleaseConfig } from '@/core/typings/Data';
import { DEFAULT_PROVIDER, type ProviderType } from '@/core/typings/Provider';
import type { ProjectReleaseConfig } from '@/release/typings/ProjectReleaseConfig';

/**
 * Reads the release configurations from the database on each call, so that a
 * change is seen at once by every instance.
 */
export default class ConfigHelper {
  /** Leaves out a configuration whose release manager is not installed. */
  static async getChannelProjectReleaseConfigs(
    channelId: string,
  ): Promise<ProjectReleaseConfig[]> {
    const projectReleaseConfigs = await Promise.all(
      (await getReleaseConfigsByChannelId(channelId)).map(
        resolveUsableReleaseConfig,
      ),
    );
    return projectReleaseConfigs.filter(
      (config): config is ProjectReleaseConfig => config !== undefined,
    );
  }

  static async hasChannelReleaseConfigs(channelId: string): Promise<boolean> {
    return (await this.getChannelProjectReleaseConfigs(channelId)).length > 0;
  }

  static async getProjectReleaseConfig(
    projectId: number,
    provider: ProviderType = DEFAULT_PROVIDER,
  ): Promise<ProjectReleaseConfig> {
    const releaseConfig = await getReleaseConfig(projectId, provider);

    if (releaseConfig === undefined) {
      throw new Error(`Unable to find release config for project ${projectId}`);
    }
    return resolveReleaseConfig(releaseConfig);
  }

  /** False too when the release manager of the configuration is not installed. */
  static async hasProjectReleaseConfig(
    projectId: number,
    provider: ProviderType = DEFAULT_PROVIDER,
  ): Promise<boolean> {
    const releaseConfig = await getReleaseConfig(projectId, provider);

    return (
      releaseConfig !== undefined &&
      (await resolveUsableReleaseConfig(releaseConfig)) !== undefined
    );
  }
}

async function resolveReleaseConfig({
  hasReleasePipeline,
  notificationChannelIds,
  projectId,
  provider,
  releaseChannelId,
  releaseManager,
  releaseTagManager,
}: DataReleaseConfig): Promise<ProjectReleaseConfig> {
  const installedReleaseManager =
    await ReleasePluginManager.findReleaseManager(releaseManager);

  if (installedReleaseManager === undefined) {
    throw new Error(
      `The release manager "${releaseManager}" of ${provider} project ${projectId} is not installed.`,
    );
  }
  return {
    hasReleasePipeline,
    notificationChannelIds,
    projectId,
    provider,
    releaseChannelId,
    releaseManager: installedReleaseManager,
    releaseTagManager: releaseTagManager
      ? ReleasePluginManager.getReleaseTagManager(releaseTagManager)
      : undefined,
  };
}

async function resolveUsableReleaseConfig(
  releaseConfig: DataReleaseConfig,
): Promise<ProjectReleaseConfig | undefined> {
  try {
    return await resolveReleaseConfig(releaseConfig);
  } catch (error) {
    logger.error(error);
    return undefined;
  }
}

function isConfigOf(
  config: ProjectReleaseConfig,
  projectId: number,
  provider: ProviderType,
): boolean {
  return (
    config.projectId === projectId &&
    (config.provider ?? DEFAULT_PROVIDER) === provider
  );
}

/** GitLab and GitHub project ids can collide: the provider must match too. */
export function isChannelRelease(
  release: DataRelease,
  channelConfigs: ProjectReleaseConfig[],
): boolean {
  return channelConfigs.some((config) =>
    isConfigOf(config, release.projectId, release.provider ?? DEFAULT_PROVIDER),
  );
}
