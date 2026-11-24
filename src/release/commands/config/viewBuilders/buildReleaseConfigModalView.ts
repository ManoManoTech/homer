import type { KnownBlock, ModalView, PlainTextOption } from '@slack/web-api';
import ReleasePluginManager from '@/core/pluginManager/ReleasePluginManager';
import { isGithubConfigured } from '@/core/services/github';
import type { ProviderType } from '@/core/typings/Provider';

export const RELEASE_CONFIG_MODAL_CALLBACK_ID = 'release-config-modal';

export const PROVIDER_LABELS: Record<ProviderType, string> = {
  gitlab: 'GitLab',
  github: 'GitHub',
};

/** What the modal shows. It travels in the `private_metadata` of the view. */
export interface ReleaseConfigModalState {
  /** Channel where the command was run. */
  channelId: string;
  /** Provider of the new configuration. Without it, the modal has no form. */
  newConfigurationProvider?: ProviderType;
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

export async function buildReleaseConfigModalView(
  state: ReleaseConfigModalState,
): Promise<ModalView> {
  const { newConfigurationProvider } = state;
  const view: ModalView = {
    type: 'modal',
    callback_id: RELEASE_CONFIG_MODAL_CALLBACK_ID,
    private_metadata: JSON.stringify(state),
    title: { type: 'plain_text', text: 'Release configuration' },
    blocks: [buildNewConfigurationBlock()],
  };

  if (newConfigurationProvider === undefined) {
    return view;
  }
  const releaseManagers = await ReleasePluginManager.listReleaseManagersOf(
    newConfigurationProvider,
  );
  const providerLabel = PROVIDER_LABELS[newConfigurationProvider];

  view.title.text = 'New release config';
  view.blocks.push({ type: 'divider' });

  if (releaseManagers.length === 0) {
    view.blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `No installed release manager supports ${providerLabel} projects, so Homer cannot release one.`,
      },
    });
    return view;
  }
  view.submit = { type: 'plain_text', text: 'Create' };
  view.blocks.push(
    ...buildFormBlocks({
      blockIdSuffix: `new-${newConfigurationProvider}`,
      providerLabel,
      releaseChannelId: state.channelId,
      releaseManagers,
    }),
  );
  return view;
}

function buildNewConfigurationBlock(): KnownBlock {
  const providers: ProviderType[] = isGithubConfigured()
    ? ['gitlab', 'github']
    : ['gitlab'];

  return {
    type: 'actions',
    block_id: 'release-config-new-block',
    elements: providers.map((provider) => ({
      type: 'button',
      action_id: `release-config-new-${provider}-action`,
      text: {
        type: 'plain_text',
        text: `New ${PROVIDER_LABELS[provider]} configuration`,
      },
      value: provider,
    })),
  };
}

interface FormData {
  /**
   * Slack keeps what the user typed in a block that has the same id in the
   * updated view. The suffix makes the blocks of another form new blocks.
   */
  blockIdSuffix: string;
  providerLabel: string;
  releaseChannelId: string;
  releaseManagers: string[];
}

function buildFormBlocks({
  blockIdSuffix,
  providerLabel,
  releaseChannelId,
  releaseManagers,
}: FormData): KnownBlock[] {
  const releasePipelineOption: PlainTextOption = {
    text: { type: 'plain_text', text: 'This project has a release pipeline' },
    value: 'hasReleasePipeline',
  };

  return [
    {
      type: 'section',
      block_id: 'release-config-provider-block',
      text: { type: 'mrkdwn', text: `*Provider:* ${providerLabel}` },
    },
    {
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
    },
    {
      type: 'input',
      block_id: `release-config-manager-block-${blockIdSuffix}`,
      label: { type: 'plain_text', text: 'Release manager' },
      element: {
        type: 'static_select',
        action_id: 'release-config-manager-input',
        options: releaseManagers.map(toOption),
        // Nothing to choose when there is only one.
        ...(releaseManagers.length === 1 && {
          initial_option: toOption(releaseManagers[0]),
        }),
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
        options: ReleasePluginManager.listReleaseTagManagers().map(toOption),
      },
    },
    {
      type: 'input',
      block_id: `release-config-release-channel-block-${blockIdSuffix}`,
      label: { type: 'plain_text', text: 'Release channel id' },
      hint: {
        type: 'plain_text',
        text: 'The channel where the project is released, for example C0123ABCD.',
      },
      element: {
        type: 'plain_text_input',
        action_id: 'release-config-release-channel-input',
        initial_value: releaseChannelId,
      },
    },
    {
      type: 'input',
      block_id: `release-config-notification-channels-block-${blockIdSuffix}`,
      label: { type: 'plain_text', text: 'Notification channel ids' },
      optional: true,
      hint: {
        type: 'plain_text',
        text: 'Channels that get the deployment messages. Separate the ids with commas.',
      },
      element: {
        type: 'plain_text_input',
        action_id: 'release-config-notification-channels-input',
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
        initial_options: [releasePipelineOption],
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
      },
    },
  ];
}

function toOption(value: string): PlainTextOption {
  return { text: { type: 'plain_text', text: value }, value };
}
