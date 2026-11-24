import type { Response } from 'express';
import { HTTP_STATUS_NO_CONTENT } from '@/constants';
import ReleasePluginManager from '@/core/pluginManager/ReleasePluginManager';
import { createReleaseConfig, getReleaseConfig } from '@/core/services/data';
import { isGithubConfigured } from '@/core/services/github';
import { logger } from '@/core/services/logger';
import { getProvider } from '@/core/services/providers/ProviderFactory';
import type { DataReleaseConfig } from '@/core/typings/Data';
import type { ModalViewSubmissionPayload } from '@/core/typings/ModalViewSubmissionPayload';
import type { ProviderType } from '@/core/typings/Provider';
import type { UnifiedProject } from '@/core/typings/UnifiedModels';
import { announceReleaseConfigCreation } from './utils/announceReleaseConfigCreation';
import {
  parseReleaseConfigModalState,
  PROVIDER_LABELS,
} from './viewBuilders/buildReleaseConfigModalView';

const CHANNEL_ID = /^[CG][A-Z0-9]+$/;

type Errors = Record<string, string>;

interface Field {
  /** The block id carries a suffix, so it is read from the submission. */
  blockId: string;
  value: string | undefined;
}

/**
 * Nothing of the opened modal is trusted: every value is checked again here,
 * since a submission can be forged or can come from an outdated modal.
 */
export async function submitReleaseConfig(
  res: Response,
  { user, view }: ModalViewSubmissionPayload,
): Promise<void> {
  const provider = getNewConfigurationProvider(view.private_metadata);

  if (provider === undefined) {
    res.sendStatus(HTTP_STATUS_NO_CONTENT);
    logger.error(
      new Error('Release configuration submitted from a modal with no form.'),
    );
    return;
  }
  const { values } = view.state;
  const projectField = getField(values, 'release-config-project-input');
  const managerField = getField(values, 'release-config-manager-input');
  const tagManagerField = getField(values, 'release-config-tag-manager-input');
  const releaseChannelField = getField(
    values,
    'release-config-release-channel-input',
  );
  const notificationChannelsField = getField(
    values,
    'release-config-notification-channels-input',
  );
  const notificationChannelIds = [
    ...new Set(
      (notificationChannelsField.value ?? '')
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean),
    ),
  ];
  const errors: Errors = {};

  const project = await checkProject(provider, projectField, errors);
  await checkReleaseManagers(provider, managerField, tagManagerField, errors);

  if (!CHANNEL_ID.test(releaseChannelField.value ?? '')) {
    errors[releaseChannelField.blockId] =
      'This is not a channel id. Open the channel details in Slack and copy the id at the bottom.';
  }
  const wrongNotificationChannel = notificationChannelIds.find(
    (entry) => !CHANNEL_ID.test(entry),
  );
  if (wrongNotificationChannel !== undefined) {
    errors[notificationChannelsField.blockId] =
      `\`${wrongNotificationChannel}\` is not a channel id. Separate ids with commas.`;
  }

  if (project === undefined || Object.keys(errors).length > 0) {
    res.json({ response_action: 'errors', errors });
    return;
  }
  const releaseConfig: DataReleaseConfig = {
    createdBy: user.id,
    description: getField(values, 'release-config-description-input').value,
    hasReleasePipeline:
      getField(values, 'release-config-options-input').value !== undefined,
    notificationChannelIds,
    projectId: project.id,
    projectPath: project.path,
    provider,
    releaseChannelId: releaseChannelField.value as string,
    releaseManager: managerField.value as string,
    releaseTagManager: tagManagerField.value,
    updatedBy: user.id,
  };

  await createReleaseConfig(releaseConfig);
  res.sendStatus(HTTP_STATUS_NO_CONTENT);

  logger.info(
    { action: 'created', ...releaseConfig, userId: user.id },
    'Release configuration created',
  );
  await announceReleaseConfigCreation(releaseConfig);
}

function getNewConfigurationProvider(
  privateMetadata: string | undefined,
): ProviderType | undefined {
  let provider: unknown;

  try {
    provider =
      parseReleaseConfigModalState(privateMetadata).newConfigurationProvider;
  } catch {
    return undefined;
  }
  if (
    provider === 'gitlab' ||
    (provider === 'github' && isGithubConfigured())
  ) {
    return provider;
  }
  return undefined;
}

function getField(values: Record<string, any>, actionId: string): Field {
  const [blockId, block] = Object.entries(values).find(
    ([, actions]) => actions[actionId] !== undefined,
  ) ?? [actionId, {}];
  const element = block[actionId] ?? {};
  const value: unknown =
    element.value ??
    element.selected_option?.value ??
    element.selected_options?.[0]?.value;

  return {
    blockId,
    value:
      typeof value === 'string' && value.trim() !== ''
        ? value.trim()
        : undefined,
  };
}

async function checkProject(
  provider: ProviderType,
  { blockId, value: query }: Field,
  errors: Errors,
): Promise<UnifiedProject | undefined> {
  const notFound = `Homer cannot find \`${query ?? ''}\` on ${PROVIDER_LABELS[provider]}. Check that Homer's account can see it.`;

  if (query === undefined) {
    errors[blockId] = notFound;
    return undefined;
  }
  let project: UnifiedProject | undefined;

  if (/^\d+$/.test(query)) {
    try {
      project = await getProvider(provider).fetchProject(Number(query));
    } catch {
      errors[blockId] = notFound;
      return undefined;
    }
  } else {
    const projects = await getProvider(provider).searchProjects(query);
    const exactProject = projects.find(
      ({ path }) => path.toLowerCase() === query.toLowerCase(),
    );

    if (exactProject === undefined && projects.length > 1) {
      errors[blockId] =
        'Several projects match. Use the exact path or the numeric id.';
      return undefined;
    }
    project = exactProject ?? projects[0];

    if (project === undefined) {
      errors[blockId] = notFound;
      return undefined;
    }
  }
  if ((await getReleaseConfig(project.id, provider)) !== undefined) {
    errors[blockId] =
      `This project already has a release configuration. Open it with \`/homer release config ${provider} ${project.id}\`.`;
    return undefined;
  }
  return project;
}

async function checkReleaseManagers(
  provider: ProviderType,
  managerField: Field,
  tagManagerField: Field,
  errors: Errors,
): Promise<void> {
  const releaseManagerName = managerField.value ?? '';
  const releaseManager =
    await ReleasePluginManager.findReleaseManager(releaseManagerName);

  if (releaseManager === undefined) {
    errors[managerField.blockId] =
      'This release manager is not installed. Choose another one.';
    return;
  }
  if (!releaseManager.providers?.includes(provider)) {
    errors[managerField.blockId] =
      `\`${releaseManagerName}\` does not support ${PROVIDER_LABELS[provider]} projects.`;
    return;
  }
  if (tagManagerField.value === undefined) {
    if (releaseManager.buildReleaseModalView === undefined) {
      errors[tagManagerField.blockId] =
        `Choose a tag manager. \`${releaseManagerName}\` does not build its own release form.`;
    }
  } else if (
    ReleasePluginManager.getReleaseTagManager(tagManagerField.value) ===
    undefined
  ) {
    errors[tagManagerField.blockId] =
      'This release tag manager does not exist. Choose another one.';
  }
}
