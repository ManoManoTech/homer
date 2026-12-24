import type { Response } from 'express';
import { HTTP_STATUS_NO_CONTENT } from '@/constants';
import ReleasePluginManager from '@/core/pluginManager/ReleasePluginManager';
import {
  createReleaseConfig,
  getProjectReleases,
  getReleaseConfig,
  updateReleaseConfig,
} from '@/core/services/data';
import { logger } from '@/core/services/logger';
import type { DataReleaseConfig } from '@/core/typings/Data';
import type { ModalViewSubmissionPayload } from '@/core/typings/ModalViewSubmissionPayload';
import type { ProviderType } from '@/core/typings/Provider';
import type { ProjectRef } from '@/core/utils/projectRef';
import { parseProjectRef } from '@/core/utils/projectRef';
import {
  announceReleaseConfigChange,
  announceReleaseConfigCreation,
} from './utils/announceReleaseConfig';
import { refreshReleaseConfigProjectPath } from './utils/fillReleaseConfigProjectPaths';
import { findProject } from './utils/findProject';
import { isChannelId } from './utils/isChannelId';
import {
  listAvailableProviders,
  PROVIDER_LABELS,
} from './utils/providerLabels';
import type { ReleaseConfigModalState } from './viewBuilders/buildReleaseConfigModalView';
import {
  buildReleaseConfigModalView,
  parseReleaseConfigModalState,
} from './viewBuilders/buildReleaseConfigModalView';

type Errors = Record<string, string>;

interface SubmittedElement {
  /** The block id carries a suffix, so it is read from the submission. */
  blockId: string;
  element: Record<string, any>;
}

interface Field {
  blockId: string;
  value: string | undefined;
}

/** The values of the form that are the same for a new and a changed configuration. */
type FormValues = Pick<
  DataReleaseConfig,
  | 'description'
  | 'hasReleasePipeline'
  | 'notificationChannelIds'
  | 'releaseChannelId'
  | 'releaseManager'
  | 'releaseTagManager'
>;

/**
 * Nothing of the opened modal is trusted: every value is checked again here,
 * since a submission can be forged or can come from an outdated modal.
 */
export async function submitReleaseConfig(
  res: Response,
  payload: ModalViewSubmissionPayload,
): Promise<void> {
  let state: Partial<ReleaseConfigModalState> = {};

  try {
    state = parseReleaseConfigModalState(payload.view.private_metadata);
  } catch {
    // Handled below: a state with neither a project nor a provider.
  }
  const { channelId, newConfigurationProvider: provider, projectRef } = state;

  if (typeof channelId === 'string' && typeof projectRef === 'string') {
    let project: ProjectRef | undefined;

    try {
      project = parseProjectRef(projectRef);
    } catch {
      // Handled below: not a project reference.
    }
    if (project !== undefined) {
      return submitChange(res, payload, channelId, projectRef, project);
    }
  }
  const availableProvider = listAvailableProviders().find(
    (candidate) => candidate === provider,
  );

  if (availableProvider !== undefined) {
    return submitCreation(res, payload, availableProvider);
  }
  res.sendStatus(HTTP_STATUS_NO_CONTENT);
  logger.error(
    new Error('Release configuration submitted from a modal with no form.'),
  );
}

async function submitCreation(
  res: Response,
  { user, view }: ModalViewSubmissionPayload,
  provider: ProviderType,
): Promise<void> {
  const { values } = view.state;
  const errors: Errors = {};
  const projectField = getField(values, 'release-config-project-input');
  const project =
    projectField.value === undefined
      ? `Homer needs the id or the path of a ${PROVIDER_LABELS[provider]} project.`
      : await findProject(provider, projectField.value);

  if (typeof project === 'string') {
    errors[projectField.blockId] = project;
  } else if ((await getReleaseConfig(project.id, provider)) !== undefined) {
    errors[projectField.blockId] =
      `This project already has a release configuration. Open it with \`/homer release config ${provider} ${project.id}\`.`;
  }
  const formValues = await readFormValues(values, provider, errors);

  if (typeof project === 'string' || Object.keys(errors).length > 0) {
    res.json({ response_action: 'errors', errors });
    return;
  }
  const releaseConfig: DataReleaseConfig = {
    ...formValues,
    createdBy: user.id,
    projectId: project.id,
    projectPath: project.path,
    provider,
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

async function submitChange(
  res: Response,
  { user, view }: ModalViewSubmissionPayload,
  channelId: string,
  projectRef: string,
  { projectId, provider }: ProjectRef,
): Promise<void> {
  const before = await getReleaseConfig(projectId, provider);

  if (before === undefined) {
    res.json({
      response_action: 'update',
      view: await buildReleaseConfigModalView({ channelId, projectRef }),
    });
    return;
  }
  const { values } = view.state;
  const errors: Errors = {};
  const formValues = await readFormValues(
    values,
    provider,
    errors,
    before.releaseManager,
  );
  const changes = Object.fromEntries(
    Object.entries(formValues).filter(
      ([key, value]) =>
        toComparable(value) !== toComparable(before[key as keyof FormValues]),
    ),
  ) as Partial<FormValues>;

  // A release in progress reads its configuration again at each step: these
  // two changes would break it.
  if ('releaseManager' in changes || 'releaseChannelId' in changes) {
    const [releaseInProgress] = await getProjectReleases(projectId, provider);

    if (releaseInProgress !== undefined) {
      const message = `Release \`${releaseInProgress.tagName}\` is in progress. End or cancel it before changing this.`;

      if ('releaseManager' in changes) {
        errors[getField(values, 'release-config-manager-input').blockId] ??=
          message;
      }
      if ('releaseChannelId' in changes) {
        errors[
          getField(values, 'release-config-release-channel-input').blockId
        ] ??= message;
      }
    }
  }
  if (Object.keys(errors).length > 0) {
    res.json({ response_action: 'errors', errors });
    return;
  }
  if (Object.keys(changes).length === 0) {
    res.sendStatus(HTTP_STATUS_NO_CONTENT);
    await refreshReleaseConfigProjectPath(before);
    return;
  }
  // Saved before the answer: the modal must not close on a save that failed.
  // `null` empties a column, while an undefined value is left as it is.
  await updateReleaseConfig(projectId, provider, {
    ...Object.fromEntries(
      Object.entries(changes).map(([key, value]) => [key, value ?? null]),
    ),
    updatedBy: user.id,
  });
  res.sendStatus(HTTP_STATUS_NO_CONTENT);

  // After the answer: Slack waits about 3 seconds, and the provider can be
  // slow. A save is when a renamed project gets its new name.
  const projectPath = await refreshReleaseConfigProjectPath(before);
  const after = { ...before, ...changes, projectPath, updatedBy: user.id };

  logger.info(
    { action: 'changed', after, before, userId: user.id },
    'Release configuration changed',
  );
  await announceReleaseConfigChange(before, after);
}

/**
 * Reads and checks the values that a new and a changed configuration share.
 *
 * @param currentReleaseManager the release manager that the configuration
 * already has: it is accepted even when it does not declare the provider.
 */
async function readFormValues(
  values: Record<string, any>,
  provider: ProviderType,
  errors: Errors,
  currentReleaseManager?: string,
): Promise<FormValues> {
  const managerField = getField(values, 'release-config-manager-input');
  const tagManagerField = getField(values, 'release-config-tag-manager-input');
  const releaseChannel = findElement(
    values,
    'release-config-release-channel-input',
  );
  const notificationChannels = findElement(
    values,
    'release-config-notification-channels-input',
  );
  // Read from the pickers only, never from a typed text. A modal that Homer
  // 3.1.0 opened has typed ids: its save must be refused here, or it would
  // remove every notification channel.
  const releaseChannelId: string =
    releaseChannel.element.selected_conversation ?? '';
  const notificationChannelIds = [
    ...new Set<string>(notificationChannels.element.selected_conversations),
  ];
  const releaseManagerName = managerField.value ?? '';
  const releaseManager =
    await ReleasePluginManager.findReleaseManager(releaseManagerName);

  if (releaseManager === undefined) {
    errors[managerField.blockId] =
      'This release manager is not installed. Choose another one.';
  } else if (
    !releaseManager.providers?.includes(provider) &&
    releaseManagerName !== currentReleaseManager
  ) {
    errors[managerField.blockId] =
      `\`${releaseManagerName}\` does not support ${PROVIDER_LABELS[provider]} projects.`;
  } else if (tagManagerField.value === undefined) {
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

  if (!isChannelId(releaseChannelId)) {
    errors[releaseChannel.blockId] = 'Choose a public or a private channel.';
  }
  if (!notificationChannelIds.every(isChannelId)) {
    errors[notificationChannels.blockId] =
      'Choose public or private channels only.';
  }

  return {
    // On one line: a line break would let a description imitate the lines of
    // the announcement.
    description: getField(
      values,
      'release-config-description-input',
    ).value?.replace(/\s+/g, ' '),
    hasReleasePipeline:
      getField(values, 'release-config-options-input').value !== undefined,
    notificationChannelIds,
    releaseChannelId,
    releaseManager: releaseManagerName,
    releaseTagManager: tagManagerField.value,
  };
}

function findElement(
  values: Record<string, any>,
  actionId: string,
): SubmittedElement {
  const [blockId, block] = Object.entries(values).find(
    ([, actions]) => actions?.[actionId] !== undefined,
  ) ?? [actionId, {}];

  return { blockId, element: block[actionId] ?? {} };
}

function getField(values: Record<string, any>, actionId: string): Field {
  const { blockId, element } = findElement(values, actionId);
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

/** The same string for two values that the announcement would show as equal. */
function toComparable(value: unknown): string {
  if (Array.isArray(value)) {
    return JSON.stringify([...new Set(value)].sort());
  }
  return JSON.stringify(value === '' || value === undefined ? null : value);
}
