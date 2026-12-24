import type {
  ConversationsSelect,
  KnownBlock,
  ModalView,
  PlainTextOption,
} from '@slack/web-api';
import { CONFIG } from '@/config';
import ReleasePluginManager from '@/core/pluginManager/ReleasePluginManager';
import {
  getReleaseConfig,
  getReleaseConfigsByChannelId,
} from '@/core/services/data';
import type { DataReleaseConfig } from '@/core/typings/Data';
import type { ProviderType } from '@/core/typings/Provider';
import { formatProjectRef, parseProjectRef } from '@/core/utils/projectRef';
import { SLACK_OPTION_TEXT_MAX_LENGTH } from '@/core/utils/truncateProjectPath';
import { isChannelId } from '../utils/isChannelId';
import {
  getProjectName,
  listAvailableProviders,
  PROVIDER_LABELS,
} from '../utils/providerLabels';
import {
  buildReleaseConfigOption,
  SLACK_MAX_OPTIONS,
} from '../utils/searchReleaseConfigOptions';

export const RELEASE_CONFIG_MODAL_CALLBACK_ID = 'release-config-modal';

/** Keeps the direct messages out of the two channel fields. */
const CHANNEL_FILTER: ConversationsSelect['filter'] = {
  include: ['public', 'private'],
};

/**
 * What the modal shows. It travels in the `private_metadata` of the view.
 * With neither a provider nor a project, the modal has no form.
 */
export interface ReleaseConfigModalState {
  /** Channel where the command was run. */
  channelId: string;
  /** Provider of the new configuration that the form creates. */
  newConfigurationProvider?: ProviderType;
  /** Reference of the project whose configuration the form changes. */
  projectRef?: string;
}

export function parseReleaseConfigModalState(
  privateMetadata: string | undefined,
): ReleaseConfigModalState {
  return JSON.parse(privateMetadata ?? '');
}

export function buildReleaseConfigModalLoadingView(): ModalView {
  return {
    type: 'modal',
    callback_id: RELEASE_CONFIG_MODAL_CALLBACK_ID,
    title: { type: 'plain_text', text: 'Release configuration' },
    blocks: [
      {
        type: 'section',
        text: { type: 'plain_text', text: ':loader: Loading, please wait…' },
      },
    ],
  };
}

/** Replaces the loading view when the modal cannot be built. */
export function buildReleaseConfigModalErrorView(): ModalView {
  return {
    type: 'modal',
    callback_id: RELEASE_CONFIG_MODAL_CALLBACK_ID,
    title: { type: 'plain_text', text: 'Release configuration' },
    blocks: [
      {
        type: 'section',
        block_id: 'release-config-error-block',
        text: {
          type: 'plain_text',
          text: 'Homer could not load the release configurations :homer-stressed: Try again later.',
        },
      },
    ],
  };
}

/** @param notice a sentence shown in place of a form. */
export async function buildReleaseConfigModalView(
  state: ReleaseConfigModalState,
  notice?: string,
): Promise<ModalView> {
  const { channelId, newConfigurationProvider, projectRef } = state;
  const loadedProject =
    notice === undefined && projectRef !== undefined
      ? parseProjectRef(projectRef)
      : undefined;
  const loadedReleaseConfig =
    loadedProject &&
    (await getReleaseConfig(loadedProject.projectId, loadedProject.provider));
  const view: ModalView = {
    type: 'modal',
    callback_id: RELEASE_CONFIG_MODAL_CALLBACK_ID,
    private_metadata: JSON.stringify({ channelId }),
    title: { type: 'plain_text', text: 'Release configuration' },
    blocks: await buildTopBlocks(
      channelId,
      getStateSuffix(state, notice),
      loadedReleaseConfig,
    ),
  };
  const showNotice = (text: string) => {
    view.blocks.push(
      { type: 'divider' },
      {
        type: 'section',
        block_id: 'release-config-notice-block',
        text: { type: 'mrkdwn', text },
      },
    );
    return view;
  };

  const showForm = (
    title: string,
    submitLabel: string,
    formState: ReleaseConfigModalState,
    formBlocks: KnownBlock[],
  ) => {
    view.private_metadata = JSON.stringify(formState);
    view.title.text = title;
    view.submit = { type: 'plain_text', text: submitLabel };
    view.blocks.push({ type: 'divider' }, ...formBlocks);
    return view;
  };

  if (notice !== undefined) {
    return showNotice(notice);
  }
  if (loadedProject !== undefined) {
    const { projectId, provider } = loadedProject;

    if (loadedReleaseConfig === undefined) {
      return showNotice('This release configuration no longer exists.');
    }
    const formBlocks = await buildFormBlocks(
      `change-${provider}-${projectId}`,
      provider,
      loadedReleaseConfig,
    );

    if (formBlocks === undefined) {
      return showNotice(getNoReleaseManagerNotice(provider));
    }
    return showForm(
      'Change release config',
      'Save',
      { channelId, projectRef },
      formBlocks,
    );
  }
  if (newConfigurationProvider === undefined) {
    return view;
  }
  const formBlocks = await buildFormBlocks(
    `new-${newConfigurationProvider}`,
    newConfigurationProvider,
    {
      hasReleasePipeline: true,
      // The command can be run in a direct message, which the field refuses.
      releaseChannelId: isChannelId(channelId) ? channelId : undefined,
    },
  );

  view.title.text = 'New release config';

  if (formBlocks === undefined) {
    return showNotice(getNoReleaseManagerNotice(newConfigurationProvider));
  }
  return showForm(
    'New release config',
    'Create',
    { channelId, newConfigurationProvider },
    formBlocks,
  );
}

function getNoReleaseManagerNotice(provider: ProviderType): string {
  return `No installed release manager supports ${PROVIDER_LABELS[provider]} projects, so Homer cannot release one.`;
}

/**
 * Names the state of the modal in the block ids of its two selects. Slack
 * keeps the choice of a select whose block id is the same in the updated
 * view: without the suffix, the list would still show a configuration next to
 * the form of a new one.
 */
function getStateSuffix(
  { newConfigurationProvider, projectRef }: ReleaseConfigModalState,
  notice: string | undefined,
): string {
  if (notice !== undefined) {
    return 'first';
  }
  if (projectRef !== undefined) {
    return `change-${projectRef}`;
  }
  return newConfigurationProvider === undefined
    ? 'first'
    : `new-${newConfigurationProvider}`;
}

/**
 * With the search on, one select holds the projects of the channel and finds
 * the others: Slack asks Homer for its options. With the search off, a plain
 * list holds the projects of the channel, because that select needs a setting
 * of the Slack application that Homer cannot see.
 */
async function buildTopBlocks(
  channelId: string,
  stateSuffix: string,
  loadedReleaseConfig: DataReleaseConfig | undefined,
): Promise<KnownBlock[]> {
  return [
    ...(CONFIG.releaseConfigSearch
      ? buildSearchBlocks(stateSuffix, loadedReleaseConfig)
      : await buildChannelListBlocks(
          channelId,
          stateSuffix,
          loadedReleaseConfig,
        )),
    {
      type: 'actions',
      block_id: 'release-config-new-block',
      elements: listAvailableProviders().map((provider) => ({
        type: 'button',
        action_id: `release-config-new-${provider}-action`,
        text: {
          type: 'plain_text',
          text: `New ${PROVIDER_LABELS[provider]} configuration`,
        },
        value: provider,
      })),
    },
  ];
}

function buildSearchBlocks(
  stateSuffix: string,
  loadedReleaseConfig: DataReleaseConfig | undefined,
): KnownBlock[] {
  return [
    {
      type: 'actions',
      block_id: `release-config-search-block-${stateSuffix}`,
      elements: [
        {
          type: 'external_select',
          action_id: 'release-config-search-action',
          // Slack asks for the options when the list opens, before any
          // typing: Homer then answers the projects of the channel.
          min_query_length: 0,
          placeholder: {
            type: 'plain_text',
            text: 'Choose or find a configuration',
          },
          ...(loadedReleaseConfig && {
            initial_option: buildReleaseConfigOption(loadedReleaseConfig),
          }),
        },
      ],
    },
    {
      // Homer cannot see whether Slack is set up to send it these requests,
      // so the last sentence covers a list that is on but never answers.
      type: 'context',
      block_id: 'release-config-search-hint-block',
      elements: [
        {
          type: 'mrkdwn',
          text: 'The list shows the projects of this channel. Type a project path or id to find a project of another channel. If the list never shows anything, ask the team that runs Homer to check its Slack settings.',
        },
      ],
    },
  ];
}

async function buildChannelListBlocks(
  channelId: string,
  stateSuffix: string,
  loadedReleaseConfig: DataReleaseConfig | undefined,
): Promise<KnownBlock[]> {
  const channelOptions = (await getReleaseConfigsByChannelId(channelId))
    .slice(0, SLACK_MAX_OPTIONS)
    .map(({ projectId, projectPath, provider }) => ({
      text: {
        type: 'plain_text' as const,
        text: `${projectPath ?? projectId} (${PROVIDER_LABELS[provider]})`.slice(
          -SLACK_OPTION_TEXT_MAX_LENGTH,
        ),
      },
      value: formatProjectRef({ projectId, provider }),
    }));
  // The configuration that the form changes, when it is one of the channel.
  const loadedRef =
    loadedReleaseConfig && formatProjectRef(loadedReleaseConfig);
  const loadedOption = channelOptions.find(({ value }) => value === loadedRef);

  if (channelOptions.length === 0) {
    return [];
  }
  return [
    {
      type: 'actions',
      block_id: `release-config-load-block-${stateSuffix}`,
      elements: [
        {
          type: 'static_select',
          action_id: 'release-config-load-action',
          placeholder: {
            type: 'plain_text',
            text: 'Configurations of this channel',
          },
          options: channelOptions,
          ...(loadedOption && { initial_option: loadedOption }),
        },
      ],
    },
  ];
}

/**
 * @param blockIdSuffix Slack keeps what the user typed in a block that has
 * the same id in the updated view. The suffix makes the blocks of another
 * form new blocks.
 * @param releaseConfig the values that the form starts with. A project id
 * means that the form changes an existing configuration.
 * @returns nothing when there is no release manager to choose: Slack refuses
 * a select with no option.
 */
async function buildFormBlocks(
  blockIdSuffix: string,
  provider: ProviderType,
  releaseConfig: Partial<DataReleaseConfig>,
): Promise<KnownBlock[] | undefined> {
  const {
    description,
    hasReleasePipeline,
    notificationChannelIds = [],
    projectId,
    projectPath,
    releaseChannelId,
    releaseManager,
    releaseTagManager,
  } = releaseConfig;
  const releasePipelineOption: PlainTextOption = {
    text: { type: 'plain_text', text: 'This project has a release pipeline' },
    value: 'hasReleasePipeline',
  };
  const tagManagerOptions =
    ReleasePluginManager.listReleaseTagManagers().map(toOption);
  const { options: managerOptions, initialOption: initialManagerOption } =
    await buildReleaseManagerOptions(provider, releaseManager);

  if (managerOptions.length === 0) {
    return undefined;
  }
  return [
    {
      type: 'section',
      block_id: 'release-config-provider-block',
      text: {
        type: 'mrkdwn',
        text: `*Provider:* ${PROVIDER_LABELS[provider]}`,
      },
    },
    projectId === undefined
      ? {
          type: 'input',
          block_id: `release-config-project-block-${blockIdSuffix}`,
          label: { type: 'plain_text', text: 'Project' },
          hint: {
            type: 'plain_text',
            text: 'The id of the project, or its path: 1148 or group/project.',
          },
          element: {
            type: 'plain_text_input',
            action_id: 'release-config-project-input',
          },
        }
      : {
          // The key of a configuration does not change.
          type: 'section',
          block_id: 'release-config-project-text-block',
          text: {
            type: 'mrkdwn',
            text: `*Project:* ${projectPath ? `${projectPath} (${projectId})` : projectId}`,
          },
        },
    {
      type: 'input',
      block_id: `release-config-manager-block-${blockIdSuffix}`,
      label: { type: 'plain_text', text: 'Release manager' },
      element: {
        type: 'static_select',
        action_id: 'release-config-manager-input',
        options: managerOptions,
        ...(initialManagerOption && { initial_option: initialManagerOption }),
      },
    },
    {
      type: 'input',
      block_id: `release-config-tag-manager-block-${blockIdSuffix}`,
      label: { type: 'plain_text', text: 'Release tag manager' },
      optional: true,
      element: {
        type: 'static_select',
        action_id: 'release-config-tag-manager-input',
        options: tagManagerOptions,
        ...(tagManagerOptions.some(
          ({ value }) => value === releaseTagManager,
        ) && {
          initial_option: toOption(releaseTagManager as string),
        }),
      },
    },
    {
      type: 'input',
      block_id: `release-config-release-channel-block-${blockIdSuffix}`,
      label: { type: 'plain_text', text: 'Release channel' },
      hint: {
        type: 'plain_text',
        // A new form starts with the channel of the command: said here, or a
        // project is set up in the wrong channel without anyone noticing.
        text:
          projectId === undefined && releaseChannelId !== undefined
            ? 'Filled with the channel you are in. Change it if the project is released from another channel.'
            : 'The channel where the project is released.',
      },
      element: {
        type: 'conversations_select',
        action_id: 'release-config-release-channel-input',
        filter: CHANNEL_FILTER,
        initial_conversation: releaseChannelId,
      },
    },
    {
      type: 'input',
      block_id: `release-config-notification-channels-block-${blockIdSuffix}`,
      label: { type: 'plain_text', text: 'Notification channels' },
      optional: true,
      hint: {
        type: 'plain_text',
        text: 'Channels that get the deployment messages.',
      },
      element: {
        type: 'multi_conversations_select',
        action_id: 'release-config-notification-channels-input',
        filter: CHANNEL_FILTER,
        ...(notificationChannelIds.length > 0 && {
          initial_conversations: notificationChannelIds,
        }),
      },
    },
    {
      type: 'input',
      block_id: `release-config-options-block-${blockIdSuffix}`,
      label: { type: 'plain_text', text: 'Options' },
      optional: true,
      element: {
        type: 'checkboxes',
        action_id: 'release-config-options-input',
        options: [releasePipelineOption],
        ...(hasReleasePipeline && { initial_options: [releasePipelineOption] }),
      },
    },
    {
      type: 'input',
      block_id: `release-config-description-block-${blockIdSuffix}`,
      label: { type: 'plain_text', text: 'Description' },
      optional: true,
      element: {
        type: 'plain_text_input',
        action_id: 'release-config-description-input',
        ...(description && { initial_value: description }),
      },
    },
    ...(projectId === undefined
      ? []
      : [
          {
            type: 'actions',
            block_id: 'release-config-remove-block',
            elements: [
              {
                type: 'button',
                action_id: 'release-config-remove-action',
                style: 'danger',
                text: {
                  type: 'plain_text',
                  text: 'Remove this configuration',
                },
                value: formatProjectRef({ projectId, provider }),
                confirm: {
                  title: { type: 'plain_text', text: 'Are you sure?' },
                  text: {
                    type: 'mrkdwn',
                    text: `Homer will no longer release \`${getProjectName({
                      projectId,
                      projectPath,
                    })}\`, and its channels will no longer receive its deployment messages.`,
                  },
                  confirm: { type: 'plain_text', text: 'Yes, remove' },
                  deny: { type: 'plain_text', text: 'No' },
                },
              },
            ],
          } satisfies KnownBlock,
        ]),
  ];
}

/**
 * The release managers that fit the provider. The one a configuration already
 * has stays in the list when it does not fit, or its other fields could not
 * be saved. One that is not installed is never offered.
 */
async function buildReleaseManagerOptions(
  provider: ProviderType,
  currentReleaseManager: string | undefined,
): Promise<{ options: PlainTextOption[]; initialOption?: PlainTextOption }> {
  const fittingReleaseManagers =
    await ReleasePluginManager.listReleaseManagersOf(provider);
  const options = fittingReleaseManagers.map(toOption);

  if (currentReleaseManager === undefined) {
    return {
      options,
      // Nothing to choose when there is only one.
      initialOption: options.length === 1 ? options[0] : undefined,
    };
  }
  if (fittingReleaseManagers.includes(currentReleaseManager)) {
    return { options, initialOption: toOption(currentReleaseManager) };
  }
  const installedReleaseManager = await ReleasePluginManager.findReleaseManager(
    currentReleaseManager,
  );

  if (installedReleaseManager === undefined) {
    return { options };
  }
  const currentOption: PlainTextOption = {
    text: {
      type: 'plain_text',
      text: `${currentReleaseManager} (${
        installedReleaseManager.providers === undefined
          ? 'provider not declared'
          : 'does not fit this provider'
      })`,
    },
    value: currentReleaseManager,
  };
  return { options: [...options, currentOption], initialOption: currentOption };
}

function toOption(value: string): PlainTextOption {
  return { text: { type: 'plain_text', text: value }, value };
}
