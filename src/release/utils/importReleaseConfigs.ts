import type { JSONSchemaType } from 'ajv';
import Ajv from 'ajv';
import ReleasePluginManager from '@/core/pluginManager/ReleasePluginManager';
import {
  createReleaseConfig,
  getReleaseConfig,
  hasReleaseConfigImport,
  recordReleaseConfigImport,
  withAdvisoryLock,
} from '@/core/services/data';
import { logger } from '@/core/services/logger';
import { DEFAULT_PROVIDER } from '@/core/typings/Provider';
import type { ProjectReleaseConfig } from '../typings/ProjectReleaseConfig';

const IMPORT_AUTHOR = 'projects.json';

type ProjectConfigJSON = Omit<
  ProjectReleaseConfig,
  'releaseManager' | 'releaseTagManager'
> & {
  releaseManager: string;
  releaseTagManager?: string;
  description?: string;
};

type ProjectConfigurationsJSON = {
  projects: Array<ProjectConfigJSON>;
};

// only one Ajv instance should be used across all the application
// maybe a singleton class would be better
const ajv = new Ajv();

const projectSchema: JSONSchemaType<ProjectConfigJSON> = {
  type: 'object',
  properties: {
    notificationChannelIds: { type: 'array', items: { type: 'string' } },
    projectId: { type: 'number' },
    provider: {
      type: 'string',
      enum: ['gitlab', 'github'],
      nullable: true,
    },
    releaseChannelId: { type: 'string' },
    releaseManager: { type: 'string' },
    releaseTagManager: { type: 'string', nullable: true },
    description: { type: 'string', nullable: true },
    hasReleasePipeline: { type: 'boolean', nullable: true },
  },
  required: [
    'notificationChannelIds',
    'projectId',
    'releaseChannelId',
    'releaseManager',
  ],
  additionalProperties: false,
};

const configsSchema: JSONSchemaType<ProjectConfigurationsJSON> = {
  type: 'object',
  properties: {
    projects: {
      type: 'array',
      items: projectSchema,
    },
  },
  required: ['projects'],
  additionalProperties: false,
};

const validateReleaseConfigFile = ajv.compile(configsSchema);

/**
 * Copies the release configurations of a `projects.json` file into the
 * database, one time: a later import would bring back the configurations that
 * users removed. The import is recorded, and a project that already has a
 * configuration keeps it.
 *
 * @returns the number of copied configurations.
 */
export async function importReleaseConfigs(file: unknown): Promise<number> {
  if (!validateReleaseConfigFile(file)) {
    logger.error(
      { errors: validateReleaseConfigFile.errors },
      'The release configuration file is not valid: nothing is imported.',
    );
    return 0;
  }
  if (file.projects.length === 0) {
    return 0;
  }
  // The lock stops two instances that start together from both importing.
  return withAdvisoryLock('release-config-import', async (transaction) => {
    if (await hasReleaseConfigImport(transaction)) {
      return 0;
    }
    const installedReleaseManagers =
      await ReleasePluginManager.listInstalledReleaseManagers();
    const importedProjects = new Set<string>();

    for (const { provider = DEFAULT_PROVIDER, ...project } of file.projects) {
      const { projectId, releaseManager, releaseTagManager } = project;
      const projectKey = `${provider}:${projectId}`;
      const label = `Release configuration import: ${provider} project ${projectId}`;

      if (importedProjects.has(projectKey)) {
        logger.warn(
          `${label} is in the file more than once. Only its first entry is imported.`,
        );
        continue;
      }
      if (
        (await getReleaseConfig(projectId, provider, transaction)) !== undefined
      ) {
        logger.warn(
          `${label} already has a release configuration. Its entry is not imported.`,
        );
        continue;
      }
      if (!installedReleaseManagers.includes(releaseManager)) {
        logger.warn(
          `${label} has a release manager that is not installed: "${releaseManager}".`,
        );
      }
      if (
        releaseTagManager !== undefined &&
        ReleasePluginManager.getReleaseTagManager(releaseTagManager) ===
          undefined
      ) {
        logger.warn(
          `${label} has a release tag manager that does not exist: "${releaseTagManager}".`,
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
    await recordReleaseConfigImport(IMPORT_AUTHOR, transaction);
    logger.info(
      `Imported ${importedProjects.size} release configuration(s) from ${IMPORT_AUTHOR}. The file is not read again.`,
    );
    return importedProjects.size;
  });
}
