import type {
  ActionsBlock,
  Button,
  Checkboxes,
  ConversationsSelect,
  InputBlock,
  ModalView,
  MultiConversationsSelect,
  PlainTextInput,
  SectionBlock,
  StaticSelect,
} from '@slack/web-api';
import request from 'supertest';
import { app } from '@/app';
import {
  createRelease,
  createReleaseConfig,
  getReleaseConfig,
  removeReleaseConfig,
  updateReleaseConfig,
} from '@/core/services/data';
import { logger } from '@/core/services/logger';
import { slackBotWebClient } from '@/core/services/slack';
import { projectFixture } from '../__fixtures__/projectFixture';
import { slackUserFixture } from '../__fixtures__/slackUserFixture';
import { getSlackHeaders } from '../utils/getSlackHeaders';
import { makeReleaseConfig } from '../utils/makeReleaseConfig';
import { mockGitlabCall } from '../utils/mockGitlabCall';
import { seedReleaseConfigs } from '../utils/seedReleaseConfigs';
import { waitFor } from '../utils/waitFor';

const CHANNEL_ID = 'C0NEWCHANNEL';

function lastUpdatedView(): ModalView {
  const calls = (slackBotWebClient.views.update as jest.Mock).mock.calls;
  return calls[calls.length - 1][0].view as ModalView;
}

async function sendCommand(text: string, channelId = CHANNEL_ID) {
  const body = { channel_id: channelId, text, trigger_id: 'triggerId' };

  return request(app)
    .post('/api/v1/homer/command')
    .set(getSlackHeaders(body))
    .send(body);
}

/** Runs `send`, then gives the view of the modal update that it causes. */
async function viewUpdatedBy(send: () => Promise<unknown>): Promise<ModalView> {
  const updateCount = (slackBotWebClient.views.update as jest.Mock).mock.calls
    .length;

  await send();
  await waitFor(() => {
    expect(
      (slackBotWebClient.views.update as jest.Mock).mock.calls.length,
    ).toBeGreaterThan(updateCount);
  });
  return lastUpdatedView();
}

async function openModal(
  text = 'release config',
  channelId = CHANNEL_ID,
): Promise<ModalView> {
  return viewUpdatedBy(() => sendCommand(text, channelId));
}

async function sendBlockAction(
  action: Record<string, unknown>,
  view: ModalView,
): Promise<ModalView> {
  const body = {
    payload: JSON.stringify({
      type: 'block_actions',
      actions: [action],
      user: { id: 'U3' },
      view: { ...view, id: 'viewId', state: { values: {} } },
    }),
  };

  return viewUpdatedBy(() =>
    request(app)
      .post('/api/v1/homer/interactive')
      .set(getSlackHeaders(body))
      .send(body),
  );
}

async function clickNewConfiguration(
  provider: 'gitlab' | 'github',
  view: ModalView,
): Promise<ModalView> {
  return sendBlockAction(
    { action_id: `release-config-new-${provider}-action`, value: provider },
    view,
  );
}

function newConfigurationButtonsOf(view: ModalView): Button[] {
  const block = view.blocks.find(
    ({ block_id }) => block_id === 'release-config-new-block',
  ) as ActionsBlock;
  return block.elements as Button[];
}

function inputBlocksOf(view: ModalView): InputBlock[] {
  return view.blocks.filter(({ type }) => type === 'input') as InputBlock[];
}

function elementOf<Element>(view: ModalView, blockIdPrefix: string): Element {
  const block = inputBlocksOf(view).find(({ block_id }) =>
    block_id?.startsWith(blockIdPrefix),
  ) as InputBlock;
  return block.element as Element;
}

function optionValuesOf(select: StaticSelect): string[] {
  return (select.options ?? []).map(({ value }) => value as string);
}

interface SubmittedForm {
  description?: string;
  hasReleasePipeline?: boolean;
  /** The channel ids are typed, as in a modal of Homer 3.1.0. */
  hasTypedChannels?: boolean;
  notificationChannelIds?: string[];
  project?: string;
  releaseChannelId?: string;
  releaseManager?: string;
  releaseTagManager?: string;
}

const PROJECT_BLOCK = 'release-config-project-block-new-gitlab';
const MANAGER_BLOCK = 'release-config-manager-block-new-gitlab';
const TAG_MANAGER_BLOCK = 'release-config-tag-manager-block-new-gitlab';
const RELEASE_CHANNEL_BLOCK = 'release-config-release-channel-block-new-gitlab';
const NOTIFICATION_CHANNELS_BLOCK =
  'release-config-notification-channels-block-new-gitlab';

async function submitForm(
  form: SubmittedForm,
  privateMetadata: Record<string, unknown>,
  blockIdSuffix: string,
  userId: string,
) {
  const {
    description,
    hasReleasePipeline = true,
    hasTypedChannels = false,
    notificationChannelIds = ['C2', 'C3'],
    project,
    releaseChannelId = 'C1',
    releaseManager = 'defaultReleaseManager',
    releaseTagManager = 'semanticReleaseTagManager',
  } = form;
  const selected = (value: string) =>
    value === '' ? null : { text: { type: 'plain_text', text: value }, value };
  const body = {
    payload: JSON.stringify({
      type: 'view_submission',
      user: { id: userId },
      view: {
        callback_id: 'release-config-modal',
        private_metadata: JSON.stringify(privateMetadata),
        state: {
          values: {
            ...(project !== undefined && {
              [`release-config-project-block-${blockIdSuffix}`]: {
                'release-config-project-input': { value: project },
              },
            }),
            [`release-config-manager-block-${blockIdSuffix}`]: {
              'release-config-manager-input': {
                selected_option: selected(releaseManager),
              },
            },
            [`release-config-tag-manager-block-${blockIdSuffix}`]: {
              'release-config-tag-manager-input': {
                selected_option: selected(releaseTagManager),
              },
            },
            [`release-config-release-channel-block-${blockIdSuffix}`]: {
              'release-config-release-channel-input': hasTypedChannels
                ? { value: releaseChannelId }
                : { selected_conversation: releaseChannelId },
            },
            [`release-config-notification-channels-block-${blockIdSuffix}`]: {
              'release-config-notification-channels-input': hasTypedChannels
                ? { value: notificationChannelIds.join(', ') }
                : { selected_conversations: notificationChannelIds },
            },
            [`release-config-options-block-${blockIdSuffix}`]: {
              'release-config-options-input': {
                selected_options: hasReleasePipeline
                  ? [{ value: 'hasReleasePipeline' }]
                  : [],
              },
            },
            [`release-config-description-block-${blockIdSuffix}`]: {
              'release-config-description-input': {
                value: description ?? null,
              },
            },
          },
        },
      },
    }),
  };

  return request(app)
    .post('/api/v1/homer/interactive')
    .set(getSlackHeaders(body))
    .send(body);
}

async function submitNewConfiguration(
  form: SubmittedForm = {},
  privateMetadata: Record<string, unknown> = {
    channelId: CHANNEL_ID,
    newConfigurationProvider: 'gitlab',
  },
) {
  return submitForm(
    { project: `${projectFixture.id}`, ...form },
    privateMetadata,
    'new-gitlab',
    'U1',
  );
}

const CHANGE_SUFFIX = `change-gitlab-${projectFixture.id}`;
const CHANGE_MANAGER_BLOCK = `release-config-manager-block-${CHANGE_SUFFIX}`;
const CHANGE_RELEASE_CHANNEL_BLOCK = `release-config-release-channel-block-${CHANGE_SUFFIX}`;

/** Submits the form of the configuration of `projectFixture`, as user U2. */
async function submitChange(form: SubmittedForm = {}) {
  return submitForm(
    form,
    { channelId: CHANNEL_ID, projectRef: `${projectFixture.id}` },
    CHANGE_SUFFIX,
    'U2',
  );
}

function blockOf<Block>(view: ModalView, blockId: string): Block {
  return view.blocks.find(({ block_id }) => block_id === blockId) as Block;
}

/** The list of the configurations of the channel: its block id has a suffix. */
function loadSelectOf(view: ModalView): StaticSelect | undefined {
  const block = view.blocks.find(({ block_id }) =>
    block_id?.startsWith('release-config-load-block'),
  ) as ActionsBlock | undefined;
  return block?.elements[0] as StaticSelect | undefined;
}

function textOf(view: ModalView, blockId: string): string | undefined {
  return blockOf<SectionBlock>(view, blockId)?.text?.text;
}

function postedMessages(): { channel: string; text: string }[] {
  return (slackBotWebClient.chat.postMessage as jest.Mock).mock.calls.map(
    ([message]) => message,
  );
}

describe('release > configuration modal', () => {
  beforeEach(() => {
    (slackBotWebClient.views.open as jest.Mock).mockResolvedValue({
      view: { id: 'viewId' },
    });
    (slackBotWebClient.views.update as jest.Mock).mockResolvedValue({
      ok: true,
    });
  });

  describe('opened with the command', () => {
    it('opens in a channel that has no release configuration', async () => {
      const view = await openModal();

      expect(slackBotWebClient.views.open).toHaveBeenCalledWith(
        expect.objectContaining({ trigger_id: 'triggerId' }),
      );
      expect(view.title).toEqual({
        type: 'plain_text',
        text: 'Release configuration',
      });
    });

    it('shows no form and nothing to submit', async () => {
      const view = await openModal();

      expect(view.submit).toBeUndefined();
      expect(inputBlocksOf(view)).toEqual([]);
    });

    it('offers a new configuration for each provider', async () => {
      const view = await openModal();

      expect(
        newConfigurationButtonsOf(view).map(({ text, value }) => [
          text.text,
          value,
        ]),
      ).toEqual([
        ['New GitLab configuration', 'gitlab'],
        ['New GitHub configuration', 'github'],
      ]);
    });

    it('says that the provider cannot be reached, in place of the loader', async () => {
      const view = await openModal('release config gitlab group/unreachable');

      expect(textOf(view, 'release-config-notice-block')).toEqual(
        'Homer cannot reach GitLab now. Try again later.',
      );
    });

    it('replaces the loader with a sentence when the modal cannot be built', async () => {
      const { Sequelize: SequelizeMock } = (await import('sequelize')) as any;
      const failingRead = jest
        .spyOn(SequelizeMock.models.ReleaseConfig, 'findAll')
        .mockRejectedValueOnce(new Error('database is down'));

      try {
        const view = await openModal();

        expect(textOf(view, 'release-config-error-block')).toEqual(
          'Homer could not load the release configurations :homer-stressed: Try again later.',
        );
        expect(view.submit).toBeUndefined();
      } finally {
        failingRead.mockRestore();
      }
    });

    it('answers with the usage when the command has more words', async () => {
      const response = await sendCommand('release config something');

      expect(response.text).toContain('Usage: `/homer release config`');
      expect(slackBotWebClient.views.open).not.toHaveBeenCalled();
    });
  });

  describe('after a click on a new configuration button', () => {
    it('shows an empty form that can be submitted', async () => {
      const view = await clickNewConfiguration('gitlab', await openModal());

      expect(view.title).toEqual({
        type: 'plain_text',
        text: 'New release config',
      });
      expect(view.submit).toEqual({ type: 'plain_text', text: 'Create' });
      expect(
        elementOf<PlainTextInput>(view, 'release-config-project-block')
          .initial_value,
      ).toBeUndefined();
    });

    it('shows the provider as text', async () => {
      const view = await clickNewConfiguration('github', await openModal());
      const providerBlock = view.blocks.find(
        ({ block_id }) => block_id === 'release-config-provider-block',
      ) as SectionBlock;

      expect(providerBlock.text?.text).toEqual('*Provider:* GitHub');
    });

    it('fills the release channel with the channel of the command', async () => {
      const view = await clickNewConfiguration('gitlab', await openModal());

      expect(
        elementOf<ConversationsSelect>(
          view,
          'release-config-release-channel-block',
        ).initial_conversation,
      ).toEqual(CHANNEL_ID);
    });

    it('says under the release channel that it is filled with the channel of the command', async () => {
      const view = await clickNewConfiguration('gitlab', await openModal());
      const block = inputBlocksOf(view).find(({ block_id }) =>
        block_id?.startsWith('release-config-release-channel-block'),
      );

      expect(block?.hint?.text).toEqual(
        'Filled with the channel you are in. Change it if the project is released from another channel.',
      );
    });

    it('leaves the release channel empty when the command is run in a direct message', async () => {
      const view = await clickNewConfiguration(
        'gitlab',
        await openModal('release config', 'D0DIRECT'),
      );
      const block = inputBlocksOf(view).find(({ block_id }) =>
        block_id?.startsWith('release-config-release-channel-block'),
      );

      expect(
        (block?.element as ConversationsSelect).initial_conversation,
      ).toBeUndefined();
      expect(block?.hint?.text).toEqual(
        'The channel where the project is released.',
      );
    });

    it('selects no notification channel', async () => {
      const view = await clickNewConfiguration('gitlab', await openModal());

      expect(
        elementOf<MultiConversationsSelect>(
          view,
          'release-config-notification-channels-block',
        ).initial_conversations,
      ).toBeUndefined();
    });

    it('offers the public and the private channels, and no direct message, in the two channel fields', async () => {
      const view = await clickNewConfiguration('gitlab', await openModal());

      expect(
        elementOf<ConversationsSelect>(
          view,
          'release-config-release-channel-block',
        ),
      ).toMatchObject({
        type: 'conversations_select',
        filter: { include: ['public', 'private'] },
      });
      expect(
        elementOf<MultiConversationsSelect>(
          view,
          'release-config-notification-channels-block',
        ),
      ).toMatchObject({
        type: 'multi_conversations_select',
        filter: { include: ['public', 'private'] },
      });
    });

    it('offers only the release managers that declare GitLab for a GitLab project', async () => {
      const view = await clickNewConfiguration('gitlab', await openModal());

      expect(
        optionValuesOf(
          elementOf<StaticSelect>(view, 'release-config-manager-block'),
        ),
      ).toEqual(['defaultReleaseManager', 'libraryReleaseManager']);
    });

    it('offers only the release managers that declare GitHub for a GitHub project', async () => {
      const view = await clickNewConfiguration('github', await openModal());

      expect(
        optionValuesOf(
          elementOf<StaticSelect>(view, 'release-config-manager-block'),
        ),
      ).toEqual(['githubReleaseManager']);
    });

    it('offers the built-in release tag managers', async () => {
      const view = await clickNewConfiguration('gitlab', await openModal());

      expect(
        optionValuesOf(
          elementOf<StaticSelect>(view, 'release-config-tag-manager-block'),
        ),
      ).toEqual([
        'federationReleaseTagManager',
        'semanticReleaseTagManager',
        'stableDateReleaseTagManager',
      ]);
    });

    it('checks the release pipeline option', async () => {
      const view = await clickNewConfiguration('gitlab', await openModal());
      const options = elementOf<Checkboxes>(
        view,
        'release-config-options-block',
      );

      expect(options.initial_options).toEqual(options.options);
    });

    it('keeps the new configuration buttons above the form', async () => {
      const view = await clickNewConfiguration('gitlab', await openModal());

      expect(newConfigurationButtonsOf(view)).toHaveLength(2);
    });

    it('gives the inputs of the GitLab form and of the GitHub form different block ids', async () => {
      const firstView = await openModal();
      const gitlabBlockIds = inputBlocksOf(
        await clickNewConfiguration('gitlab', firstView),
      ).map(({ block_id }) => block_id);
      const githubBlockIds = inputBlocksOf(
        await clickNewConfiguration('github', firstView),
      ).map(({ block_id }) => block_id);

      expect(gitlabBlockIds).toHaveLength(7);
      expect(
        githubBlockIds.filter((blockId) => gitlabBlockIds.includes(blockId)),
      ).toEqual([]);
    });

    it('shows a sentence in place of the form when Slack refuses the form', async () => {
      const firstView = await openModal();
      (slackBotWebClient.views.update as jest.Mock).mockRejectedValueOnce(
        new Error('invalid_arguments'),
      );

      await clickNewConfiguration('gitlab', firstView);

      await waitFor(() =>
        expect(textOf(lastUpdatedView(), 'release-config-error-block')).toEqual(
          'Homer could not load the release configurations :homer-stressed: Try again later.',
        ),
      );
    });
  });

  describe('submitted as a new configuration', () => {
    beforeEach(() => {
      mockGitlabCall(`/projects/${projectFixture.id}`, projectFixture);
      (slackBotWebClient.chat.postMessage as jest.Mock).mockResolvedValue({
        ok: true,
      });
    });

    it('stores the release configuration of the project', async () => {
      const response = await submitNewConfiguration({
        description: 'The website',
      });

      expect(response.status).toEqual(204);
      expect(await getReleaseConfig(projectFixture.id, 'gitlab')).toEqual({
        createdBy: 'U1',
        description: 'The website',
        hasReleasePipeline: true,
        notificationChannelIds: ['C2', 'C3'],
        projectId: projectFixture.id,
        projectPath: 'diaspora/diaspora-project-site',
        provider: 'gitlab',
        releaseChannelId: 'C1',
        releaseManager: 'defaultReleaseManager',
        releaseTagManager: 'semanticReleaseTagManager',
        updatedBy: 'U1',
      });
    });

    it('stores a project given by its path', async () => {
      mockGitlabCall(
        '/projects?search=diaspora%2Fdiaspora-project-site&search_namespaces=true',
        [projectFixture],
      );

      await submitNewConfiguration({
        project: 'diaspora/diaspora-project-site',
      });

      expect(await getReleaseConfig(projectFixture.id, 'gitlab')).toBeDefined();
    });

    it('stores the project whose path is exactly the given one when several match', async () => {
      mockGitlabCall(
        '/projects?search=diaspora%2Fdiaspora-project-site&search_namespaces=true',
        [
          {
            ...projectFixture,
            id: 7,
            path_with_namespace: 'diaspora/diaspora-project-site-fork',
          },
          projectFixture,
        ],
      );

      await submitNewConfiguration({
        project: 'diaspora/diaspora-project-site',
      });

      expect(await getReleaseConfig(projectFixture.id, 'gitlab')).toBeDefined();
      expect(await getReleaseConfig(7, 'gitlab')).toBeUndefined();
    });

    it('stores no notification channel when the field is empty', async () => {
      await submitNewConfiguration({ notificationChannelIds: [] });

      expect(
        (await getReleaseConfig(projectFixture.id, 'gitlab'))
          ?.notificationChannelIds,
      ).toEqual([]);
    });

    it('stores that the project has no release pipeline when the option is not checked', async () => {
      await submitNewConfiguration({ hasReleasePipeline: false });

      expect(
        (await getReleaseConfig(projectFixture.id, 'gitlab'))
          ?.hasReleasePipeline,
      ).toEqual(false);
    });

    it('refuses a project that Homer cannot read', async () => {
      const response = await submitNewConfiguration({ project: '999' });

      expect(response.body).toEqual({
        response_action: 'errors',
        errors: {
          [PROJECT_BLOCK]:
            "Homer cannot find `999` on GitLab. Check that Homer's account can see it.",
        },
      });
    });

    it('refuses a path when the only project found has another path', async () => {
      mockGitlabCall(
        '/projects?search=diaspora%2Fdiaspora&search_namespaces=true',
        [projectFixture],
      );

      const response = await submitNewConfiguration({
        project: 'diaspora/diaspora',
      });

      expect(response.body.errors).toEqual({
        [PROJECT_BLOCK]:
          "Homer cannot find `diaspora/diaspora` on GitLab. Check that Homer's account can see it.",
      });
      expect(
        await getReleaseConfig(projectFixture.id, 'gitlab'),
      ).toBeUndefined();
    });

    it('says that the provider cannot be reached when the search of the project fails', async () => {
      const response = await submitNewConfiguration({
        project: 'group/unreachable',
      });

      expect(response.body.errors).toEqual({
        [PROJECT_BLOCK]: 'Homer cannot reach GitLab now. Try again later.',
      });
    });

    it('refuses a path that several projects match', async () => {
      mockGitlabCall('/projects?search=diaspora', [
        projectFixture,
        { ...projectFixture, id: 7, path_with_namespace: 'diaspora/other' },
      ]);

      const response = await submitNewConfiguration({ project: 'diaspora' });

      expect(response.body.errors).toEqual({
        [PROJECT_BLOCK]:
          'Several projects match. Use the exact path or the numeric id.',
      });
    });

    it('refuses a project that already has a release configuration', async () => {
      await createReleaseConfig(
        makeReleaseConfig({
          projectId: projectFixture.id,
          releaseChannelId: 'C9',
        }),
      );

      const response = await submitNewConfiguration();

      expect(response.body.errors).toEqual({
        [PROJECT_BLOCK]: `This project already has a release configuration. Open it with \`/homer release config gitlab ${projectFixture.id}\`.`,
      });
      expect(
        (await getReleaseConfig(projectFixture.id, 'gitlab'))?.releaseChannelId,
      ).toEqual('C9');
    });

    it('refuses a release manager that is not installed', async () => {
      const response = await submitNewConfiguration({
        releaseManager: '../../src/app',
      });

      expect(response.body.errors).toEqual({
        [MANAGER_BLOCK]:
          'This release manager is not installed. Choose another one.',
      });
    });

    it('refuses a release manager that does not declare the provider', async () => {
      const response = await submitNewConfiguration({
        releaseManager: 'githubReleaseManager',
      });

      expect(response.body.errors).toEqual({
        [MANAGER_BLOCK]:
          '`githubReleaseManager` does not support GitLab projects.',
      });
    });

    it('asks for a release tag manager when the release manager builds no release form', async () => {
      const response = await submitNewConfiguration({ releaseTagManager: '' });

      expect(response.body.errors).toEqual({
        [TAG_MANAGER_BLOCK]:
          'Choose a tag manager. `defaultReleaseManager` does not build its own release form.',
      });
    });

    it('refuses a release tag manager that does not exist', async () => {
      const response = await submitNewConfiguration({
        releaseTagManager: 'missingTagManager',
      });

      expect(response.body.errors).toEqual({
        [TAG_MANAGER_BLOCK]:
          'This release tag manager does not exist. Choose another one.',
      });
    });

    it('refuses a release channel that is a direct message', async () => {
      const response = await submitNewConfiguration({
        releaseChannelId: 'D0DIRECT',
      });

      expect(response.body.errors).toEqual({
        [RELEASE_CHANNEL_BLOCK]: 'Choose a public or a private channel.',
      });
    });

    it('refuses a notification channel that is a direct message', async () => {
      const response = await submitNewConfiguration({
        notificationChannelIds: ['C2', 'D0DIRECT'],
      });

      expect(response.body.errors).toEqual({
        [NOTIFICATION_CHANNELS_BLOCK]:
          'Choose public or private channels only.',
      });
    });

    it('reports every field at fault in one answer', async () => {
      const response = await submitNewConfiguration({
        project: '999',
        releaseChannelId: 'nope',
      });

      expect(Object.keys(response.body.errors)).toEqual([
        PROJECT_BLOCK,
        RELEASE_CHANNEL_BLOCK,
      ]);
    });

    it('stores a private channel whose id starts with G', async () => {
      const response = await submitNewConfiguration({
        notificationChannelIds: ['G2'],
        releaseChannelId: 'G1',
      });

      expect(response.status).toEqual(204);
      expect(await getReleaseConfig(projectFixture.id, 'gitlab')).toMatchObject(
        { notificationChannelIds: ['G2'], releaseChannelId: 'G1' },
      );
    });

    it('stores nothing when a field is refused', async () => {
      await submitNewConfiguration({ releaseChannelId: 'nope' });

      expect(
        await getReleaseConfig(projectFixture.id, 'gitlab'),
      ).toBeUndefined();
    });

    it('stores nothing when the modal was not in the new configuration state', async () => {
      const response = await submitNewConfiguration(
        {},
        { channelId: CHANNEL_ID },
      );

      expect(response.status).toEqual(204);
      expect(
        await getReleaseConfig(projectFixture.id, 'gitlab'),
      ).toBeUndefined();
    });

    it('announces the new configuration in the release channel and in each notification channel', async () => {
      await submitNewConfiguration();
      await waitFor(() => expect(postedMessages()).toHaveLength(3));

      expect(postedMessages().map(({ channel }) => channel)).toEqual([
        'C1',
        'C2',
        'C3',
      ]);
      expect(postedMessages()[0].text).toEqual(
        ':homer: <@U1> created the release configuration of project `diaspora/diaspora-project-site` (GitLab).\n' +
          '• Release channel: <#C1>\n' +
          '• Notification channels: <#C2>, <#C3>\n' +
          '• Release manager: `defaultReleaseManager`\n' +
          '• Release tag manager: `semanticReleaseTagManager`',
      );
    });

    it('announces one time in a channel that is both the release channel and a notification channel', async () => {
      await submitNewConfiguration({ notificationChannelIds: ['C1', 'C2'] });
      await waitFor(() => expect(postedMessages()).toHaveLength(2));

      expect(postedMessages().map(({ channel }) => channel)).toEqual([
        'C1',
        'C2',
      ]);
    });

    it('tells the user which channels Homer could not reach and keeps the configuration', async () => {
      (slackBotWebClient.chat.postMessage as jest.Mock).mockImplementation(
        async ({ channel }) => {
          if (channel === 'C2') {
            throw new Error('channel_not_found');
          }
          return { ok: true };
        },
      );

      await submitNewConfiguration();
      await waitFor(() =>
        expect(postedMessages().map(({ channel }) => channel)).toContain('U1'),
      );

      expect(
        postedMessages().find(({ channel }) => channel === 'U1')?.text,
      ).toEqual(
        'The release configuration of project `diaspora/diaspora-project-site` is saved, but Homer could not post in <#C2>. Check that the channel is not archived and, if it is private, that Homer is a member of it.',
      );
      expect(await getReleaseConfig(projectFixture.id, 'gitlab')).toBeDefined();
    });

    it('logs the new configuration with the user who created it', async () => {
      await submitNewConfiguration();

      expect(logger.info).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'created',
          projectId: projectFixture.id,
          provider: 'gitlab',
          userId: 'U1',
        }),
        'Release configuration created',
      );
    });
  });

  describe('list of the configurations of the channel', () => {
    it('is not shown in a channel that has no release configuration', async () => {
      const view = await openModal();

      expect(loadSelectOf(view)).toBeUndefined();
    });

    it('holds the release configurations of the channel only', async () => {
      await createReleaseConfig(
        makeReleaseConfig({
          projectId: 1,
          projectPath: 'group/website',
          releaseChannelId: CHANNEL_ID,
        }),
      );
      await createReleaseConfig(
        makeReleaseConfig({
          projectId: 2,
          provider: 'github',
          releaseChannelId: CHANNEL_ID,
        }),
      );
      await createReleaseConfig(
        makeReleaseConfig({ projectId: 3, releaseChannelId: 'C9' }),
      );

      const view = await openModal();
      expect(
        (loadSelectOf(view)?.options ?? []).map(({ text, value }) => [
          text.text,
          value,
        ]),
      ).toEqual([
        ['group/website (GitLab)', '1'],
        ['2 (GitHub)', 'github:2'],
      ]);
    });

    it('does not repeat the command forms, which the help gives', async () => {
      const view = await openModal();

      expect(blockOf(view, 'release-config-help-block')).toBeUndefined();
    });
  });

  describe('with a loaded configuration', () => {
    beforeEach(async () => {
      await createReleaseConfig(
        makeReleaseConfig({
          description: 'The website',
          hasReleasePipeline: false,
          projectId: projectFixture.id,
          projectPath: 'diaspora/diaspora-project-site',
          releaseChannelId: CHANNEL_ID,
        }),
      );
    });

    async function loadFromList(): Promise<ModalView> {
      return sendBlockAction(
        {
          action_id: 'release-config-load-action',
          selected_option: { value: `${projectFixture.id}` },
        },
        await openModal(),
      );
    }

    it('shows a form that saves a change, after a choice in the list of the channel', async () => {
      const view = await loadFromList();

      expect(view.title).toEqual({
        type: 'plain_text',
        text: 'Change release config',
      });
      expect(view.submit).toEqual({ type: 'plain_text', text: 'Save' });
    });

    it('shows the loaded configuration as the choice of the list of the channel', async () => {
      const view = await loadFromList();

      expect(loadSelectOf(view)?.initial_option?.value).toEqual(
        `${projectFixture.id}`,
      );
    });

    it('shows no choice in the list of the channel on the form of a new configuration', async () => {
      const view = await clickNewConfiguration('gitlab', await loadFromList());

      expect(loadSelectOf(view)?.initial_option).toBeUndefined();
    });

    it('gives the list of the channel another block id on each form, so that Slack does not keep an earlier choice', async () => {
      const firstView = await openModal();
      const loadedView = await loadFromList();
      const newView = await clickNewConfiguration('gitlab', firstView);
      const blockIdOf = (view: ModalView) =>
        view.blocks.find(({ block_id }) =>
          block_id?.startsWith('release-config-load-block'),
        )?.block_id;

      expect(
        new Set([
          blockIdOf(firstView),
          blockIdOf(loadedView),
          blockIdOf(newView),
        ]).size,
      ).toEqual(3);
    });

    it('does not say that the release channel is filled with the channel of the command', async () => {
      const block = inputBlocksOf(await loadFromList()).find(({ block_id }) =>
        block_id?.startsWith('release-config-release-channel-block'),
      );

      expect(block?.hint?.text).toEqual(
        'The channel where the project is released.',
      );
    });

    it('shows the provider and the project as text', async () => {
      const view = await loadFromList();

      expect(textOf(view, 'release-config-provider-block')).toEqual(
        '*Provider:* GitLab',
      );
      expect(textOf(view, 'release-config-project-text-block')).toEqual(
        `*Project:* diaspora/diaspora-project-site (${projectFixture.id})`,
      );
      expect(
        inputBlocksOf(view).some(({ block_id }) =>
          block_id?.startsWith('release-config-project-block'),
        ),
      ).toEqual(false);
    });

    it('fills the form with the values of the configuration', async () => {
      const view = await loadFromList();

      expect(
        elementOf<StaticSelect>(view, 'release-config-manager-block')
          .initial_option?.value,
      ).toEqual('defaultReleaseManager');
      expect(
        elementOf<StaticSelect>(view, 'release-config-tag-manager-block')
          .initial_option?.value,
      ).toEqual('semanticReleaseTagManager');
      expect(
        elementOf<ConversationsSelect>(
          view,
          'release-config-release-channel-block',
        ).initial_conversation,
      ).toEqual(CHANNEL_ID);
      expect(
        elementOf<MultiConversationsSelect>(
          view,
          'release-config-notification-channels-block',
        ).initial_conversations,
      ).toEqual(['C2', 'C3']);
      expect(
        elementOf<PlainTextInput>(view, 'release-config-description-block')
          .initial_value,
      ).toEqual('The website');
      expect(
        elementOf<Checkboxes>(view, 'release-config-options-block')
          .initial_options,
      ).toBeUndefined();
    });

    it('gives its inputs block ids that the new configuration form does not have', async () => {
      const changeBlockIds = inputBlocksOf(await loadFromList()).map(
        ({ block_id }) => block_id,
      );
      const newBlockIds = inputBlocksOf(
        await clickNewConfiguration('gitlab', await openModal()),
      ).map(({ block_id }) => block_id);

      expect(changeBlockIds).toHaveLength(6);
      expect(
        changeBlockIds.filter((blockId) => newBlockIds.includes(blockId)),
      ).toEqual([]);
    });

    it('gives its inputs other block ids when a second configuration is loaded, so that Slack does not keep the channels of the first one', async () => {
      await createReleaseConfig(
        makeReleaseConfig({
          notificationChannelIds: ['C7'],
          projectId: 7,
          releaseChannelId: CHANNEL_ID,
        }),
      );
      const firstForm = await loadFromList();
      const secondForm = await sendBlockAction(
        {
          action_id: 'release-config-load-action',
          selected_option: { value: '7' },
        },
        firstForm,
      );
      const firstBlockIds = inputBlocksOf(firstForm).map(
        ({ block_id }) => block_id,
      );
      const secondBlockIds = inputBlocksOf(secondForm).map(
        ({ block_id }) => block_id,
      );

      expect(secondBlockIds).toHaveLength(6);
      expect(
        secondBlockIds.filter((blockId) => firstBlockIds.includes(blockId)),
      ).toEqual([]);
      expect(
        elementOf<MultiConversationsSelect>(
          secondForm,
          'release-config-notification-channels-block',
        ).initial_conversations,
      ).toEqual(['C7']);
    });

    it('shows a sentence in place of the form when Slack refuses the form', async () => {
      const firstView = await openModal();
      (slackBotWebClient.views.update as jest.Mock).mockRejectedValueOnce(
        new Error('invalid_arguments'),
      );

      await sendBlockAction(
        {
          action_id: 'release-config-load-action',
          selected_option: { value: `${projectFixture.id}` },
        },
        firstView,
      );

      await waitFor(() =>
        expect(textOf(lastUpdatedView(), 'release-config-error-block')).toEqual(
          'Homer could not load the release configurations :homer-stressed: Try again later.',
        ),
      );
    });

    it('opens on the configuration of the project given by id in the command', async () => {
      mockGitlabCall(`/projects/${projectFixture.id}`, projectFixture);

      const view = await openModal(
        `release config gitlab ${projectFixture.id}`,
      );

      expect(textOf(view, 'release-config-project-text-block')).toEqual(
        `*Project:* diaspora/diaspora-project-site (${projectFixture.id})`,
      );
    });

    it('opens on the configuration of the project given by path in the command', async () => {
      mockGitlabCall(
        '/projects?search=diaspora%2Fdiaspora-project-site&search_namespaces=true',
        [projectFixture],
      );

      const view = await openModal(
        'release config gitlab diaspora/diaspora-project-site',
      );

      expect(view.submit).toEqual({ type: 'plain_text', text: 'Save' });
    });

    it('opens with no form and says so when the project of the command has no configuration', async () => {
      mockGitlabCall('/projects/4242', { ...projectFixture, id: 4242 });

      const view = await openModal('release config gitlab 4242');

      expect(textOf(view, 'release-config-notice-block')).toEqual(
        'No release configuration for `gitlab 4242`.',
      );
      expect(view.submit).toBeUndefined();
      expect(inputBlocksOf(view)).toEqual([]);
    });

    it('opens with no form and says so when the path of the command matches no project', async () => {
      mockGitlabCall('/projects?search=nothing', []);

      const view = await openModal('release config gitlab nothing');

      expect(textOf(view, 'release-config-notice-block')).toEqual(
        "Homer cannot find `nothing` on GitLab. Check that Homer's account can see it.",
      );
    });

    it('answers with the usage when the provider of the command is unknown', async () => {
      const response = await sendCommand('release config bitbucket 12');

      expect(response.text).toContain(
        'Usage: `/homer release config` or `/homer release config <gitlab|github> <project id or path>`',
      );
    });

    it('keeps the release manager of the configuration in the list when it does not fit the provider', async () => {
      await updateReleaseConfig(projectFixture.id, 'gitlab', {
        releaseManager: 'githubReleaseManager',
      });

      const select = elementOf<StaticSelect>(
        await loadFromList(),
        'release-config-manager-block',
      );

      expect(select.initial_option).toEqual({
        text: {
          type: 'plain_text',
          text: 'githubReleaseManager (does not fit this provider)',
        },
        value: 'githubReleaseManager',
      });
      expect(optionValuesOf(select)).toEqual([
        'defaultReleaseManager',
        'libraryReleaseManager',
        'githubReleaseManager',
      ]);
    });

    it('selects no release manager when the one of the configuration is not installed', async () => {
      await updateReleaseConfig(projectFixture.id, 'gitlab', {
        releaseManager: 'missingReleaseManager',
      });

      const select = elementOf<StaticSelect>(
        await loadFromList(),
        'release-config-manager-block',
      );

      expect(select.initial_option).toBeUndefined();
      expect(optionValuesOf(select)).toEqual([
        'defaultReleaseManager',
        'libraryReleaseManager',
      ]);
    });

    describe('and removed', () => {
      beforeEach(() => {
        (slackBotWebClient.chat.postMessage as jest.Mock).mockResolvedValue({
          ok: true,
        });
      });

      async function clickRemove(): Promise<ModalView> {
        return sendBlockAction(
          {
            action_id: 'release-config-remove-action',
            value: `${projectFixture.id}`,
          },
          await loadFromList(),
        );
      }

      it('offers a remove button that asks for a confirmation', async () => {
        const [button] = blockOf<ActionsBlock>(
          await loadFromList(),
          'release-config-remove-block',
        ).elements as Button[];

        expect(button).toMatchObject({
          action_id: 'release-config-remove-action',
          style: 'danger',
          text: { type: 'plain_text', text: 'Remove this configuration' },
          value: `${projectFixture.id}`,
        });
        expect(button.confirm?.text).toEqual({
          type: 'mrkdwn',
          text: 'Homer will no longer release `diaspora/diaspora-project-site`, and its channels will no longer receive its deployment messages.',
        });
      });

      it('does not offer a remove button on the form of a new configuration', async () => {
        const view = await clickNewConfiguration('gitlab', await openModal());

        expect(blockOf(view, 'release-config-remove-block')).toBeUndefined();
      });

      it('removes the release configuration', async () => {
        await clickRemove();

        expect(
          await getReleaseConfig(projectFixture.id, 'gitlab'),
        ).toBeUndefined();
      });

      it('shows that the configuration is removed, with no form', async () => {
        const view = await clickRemove();

        expect(textOf(view, 'release-config-notice-block')).toEqual(
          'The release configuration of `diaspora/diaspora-project-site` is removed.',
        );
        expect(view.submit).toBeUndefined();
        expect(inputBlocksOf(view)).toEqual([]);
      });

      it('announces the removal in the release channel and in each notification channel', async () => {
        await clickRemove();
        await waitFor(() => expect(postedMessages()).toHaveLength(3));

        expect(postedMessages().map(({ channel }) => channel)).toEqual([
          CHANNEL_ID,
          'C2',
          'C3',
        ]);
        expect(postedMessages()[0].text).toEqual(
          ':homer: <@U3> removed the release configuration of project `diaspora/diaspora-project-site` (GitLab). Homer no longer releases this project, and its channels no longer receive its deployment messages.',
        );
      });

      it('announces the removal when Slack refuses the update of the modal', async () => {
        const loadedView = await loadFromList();
        (slackBotWebClient.views.update as jest.Mock).mockRejectedValueOnce(
          new Error('not_found'),
        );

        await sendBlockAction(
          {
            action_id: 'release-config-remove-action',
            value: `${projectFixture.id}`,
          },
          loadedView,
        );
        await waitFor(() => expect(postedMessages()).toHaveLength(3));

        expect(postedMessages().map(({ channel }) => channel)).toEqual([
          CHANNEL_ID,
          'C2',
          'C3',
        ]);
      });

      it('logs the removal with the removed values', async () => {
        await clickRemove();

        expect(logger.info).toHaveBeenCalledWith(
          expect.objectContaining({
            action: 'removed',
            before: expect.objectContaining({
              projectId: projectFixture.id,
              releaseChannelId: CHANNEL_ID,
            }),
            userId: 'U3',
          }),
          'Release configuration removed',
        );
      });

      it('refuses the removal while a release of the project is in progress and names the release', async () => {
        await createRelease({
          description: '',
          failedDeployments: [],
          projectId: projectFixture.id,
          provider: 'gitlab',
          slackAuthor: slackUserFixture,
          startedDeployments: [],
          state: 'created',
          tagName: 'stable-1',
          successfulDeployments: [],
        });

        const view = await clickRemove();

        expect(textOf(view, 'release-config-notice-block')).toEqual(
          'Release `stable-1` is in progress. End or cancel it before removing this configuration.',
        );
        expect(
          await getReleaseConfig(projectFixture.id, 'gitlab'),
        ).toBeDefined();
        expect(postedMessages()).toEqual([]);
      });

      it('says that the configuration no longer exists when it was removed in the meantime', async () => {
        const loadedView = await loadFromList();
        await removeReleaseConfig(projectFixture.id, 'gitlab');

        const view = await sendBlockAction(
          {
            action_id: 'release-config-remove-action',
            value: `${projectFixture.id}`,
          },
          loadedView,
        );

        expect(textOf(view, 'release-config-notice-block')).toEqual(
          'This release configuration no longer exists.',
        );
        expect(postedMessages()).toEqual([]);
      });
    });

    describe('and submitted', () => {
      beforeEach(() => {
        (slackBotWebClient.chat.postMessage as jest.Mock).mockResolvedValue({
          ok: true,
        });
      });

      it('stores the changed values and who changed them', async () => {
        const response = await submitChange({
          hasReleasePipeline: true,
          notificationChannelIds: ['C4'],
          releaseChannelId: 'C9',
          releaseManager: 'libraryReleaseManager',
          releaseTagManager: 'stableDateReleaseTagManager',
        });

        expect(response.status).toEqual(204);
        expect(await getReleaseConfig(projectFixture.id, 'gitlab')).toEqual({
          createdBy: 'U1',
          description: null,
          hasReleasePipeline: true,
          notificationChannelIds: ['C4'],
          projectId: projectFixture.id,
          projectPath: 'diaspora/diaspora-project-site',
          provider: 'gitlab',
          releaseChannelId: 'C9',
          releaseManager: 'libraryReleaseManager',
          releaseTagManager: 'stableDateReleaseTagManager',
          updatedBy: 'U2',
        });
      });

      it('announces the change in the old channels and in the new ones', async () => {
        await submitChange({
          description: 'The website',
          hasReleasePipeline: false,
          notificationChannelIds: ['C2', 'C4'],
          releaseChannelId: 'C9',
        });
        await waitFor(() => expect(postedMessages()).toHaveLength(5));

        expect(postedMessages().map(({ channel }) => channel)).toEqual([
          CHANNEL_ID,
          'C2',
          'C3',
          'C9',
          'C4',
        ]);
        expect(postedMessages()[0].text).toEqual(
          ':homer: <@U2> changed the release configuration of project `diaspora/diaspora-project-site` (GitLab).\n' +
            `• Release channel: <#${CHANNEL_ID}> → <#C9>\n` +
            '• Notification channels added: <#C4>\n' +
            '• Notification channels removed: <#C3> (they no longer receive the deployment messages of this project)',
        );
      });

      it('names each other changed value in the announcement', async () => {
        await submitChange({
          description: 'New text',
          hasReleasePipeline: true,
          releaseChannelId: CHANNEL_ID,
          releaseManager: 'libraryReleaseManager',
          releaseTagManager: 'stableDateReleaseTagManager',
        });
        await waitFor(() => expect(postedMessages()).toHaveLength(3));

        expect(postedMessages()[0].text).toEqual(
          ':homer: <@U2> changed the release configuration of project `diaspora/diaspora-project-site` (GitLab).\n' +
            '• Release manager: `defaultReleaseManager` → `libraryReleaseManager`\n' +
            '• Release tag manager: `semanticReleaseTagManager` → `stableDateReleaseTagManager`\n' +
            '• Release pipeline: no → yes\n' +
            '• Description: The website → New text',
        );
      });

      it('stores and announces nothing when no value changed', async () => {
        const response = await submitChange({
          description: 'The website',
          hasReleasePipeline: false,
          releaseChannelId: CHANNEL_ID,
        });

        expect(response.status).toEqual(204);
        expect(
          (await getReleaseConfig(projectFixture.id, 'gitlab'))?.updatedBy,
        ).toEqual('U1');
        expect(postedMessages()).toEqual([]);
      });

      it('stores and announces nothing when the notification channels are given in another order', async () => {
        await submitChange({
          description: 'The website',
          hasReleasePipeline: false,
          notificationChannelIds: ['C3', 'C2'],
          releaseChannelId: CHANNEL_ID,
        });

        expect(
          await getReleaseConfig(projectFixture.id, 'gitlab'),
        ).toMatchObject({
          notificationChannelIds: ['C2', 'C3'],
          updatedBy: 'U1',
        });
        expect(postedMessages()).toEqual([]);
      });

      it('stores and announces a description on one line', async () => {
        await submitChange({
          description: 'New text\n• Release channel: moved',
          hasReleasePipeline: false,
          releaseChannelId: CHANNEL_ID,
        });
        await waitFor(() => expect(postedMessages()).toHaveLength(3));

        expect(
          (await getReleaseConfig(projectFixture.id, 'gitlab'))?.description,
        ).toEqual('New text • Release channel: moved');
        expect(postedMessages()[0].text.split('\n')).toHaveLength(2);
      });

      it('announces a value that was removed as none', async () => {
        await submitChange({
          hasReleasePipeline: false,
          releaseChannelId: CHANNEL_ID,
        });
        await waitFor(() => expect(postedMessages()).toHaveLength(3));

        expect(postedMessages()[0].text).toEqual(
          ':homer: <@U2> changed the release configuration of project `diaspora/diaspora-project-site` (GitLab).\n' +
            '• Description: The website → none',
        );
      });

      it('refuses the typed channel ids of a modal that an earlier Homer opened and keeps the notification channels', async () => {
        const response = await submitChange({
          hasTypedChannels: true,
          releaseChannelId: CHANNEL_ID,
        });

        expect(response.body.errors).toEqual({
          [CHANGE_RELEASE_CHANNEL_BLOCK]:
            'Choose a public or a private channel.',
        });
        expect(
          (await getReleaseConfig(projectFixture.id, 'gitlab'))
            ?.notificationChannelIds,
        ).toEqual(['C2', 'C3']);
      });

      it('stores nothing when the project of the modal cannot be read', async () => {
        const response = await submitForm(
          { releaseChannelId: 'C9' },
          { channelId: CHANNEL_ID, projectRef: 'not-a-project' },
          CHANGE_SUFFIX,
          'U2',
        );

        expect(response.status).toEqual(204);
        expect(
          (await getReleaseConfig(projectFixture.id, 'gitlab'))
            ?.releaseChannelId,
        ).toEqual(CHANNEL_ID);
      });

      describe('for a project that was renamed', () => {
        const storedPath = async () =>
          (await getReleaseConfig(projectFixture.id, 'gitlab'))?.projectPath;

        beforeEach(() => {
          mockGitlabCall(`/projects/${projectFixture.id}`, {
            ...projectFixture,
            path_with_namespace: 'diaspora/renamed',
          });
        });

        it('stores the new path of the project', async () => {
          await submitChange({ releaseChannelId: 'C9' });

          await waitFor(async () =>
            expect(await storedPath()).toEqual('diaspora/renamed'),
          );
        });

        it('names the project by its new path in the announcement', async () => {
          await submitChange({ releaseChannelId: 'C9' });
          await waitFor(() => expect(postedMessages()).toHaveLength(4));

          expect(postedMessages()[0].text).toContain(
            'changed the release configuration of project `diaspora/renamed` (GitLab).',
          );
        });

        it('stores the new path when no value of the form changed, without an announcement', async () => {
          await submitChange({
            description: 'The website',
            hasReleasePipeline: false,
            releaseChannelId: CHANNEL_ID,
          });

          await waitFor(async () =>
            expect(await storedPath()).toEqual('diaspora/renamed'),
          );
          expect(postedMessages()).toEqual([]);
        });

        it('does not count the new path as a change by the user', async () => {
          await submitChange({
            description: 'The website',
            hasReleasePipeline: false,
            releaseChannelId: CHANNEL_ID,
          });
          await waitFor(async () =>
            expect(await storedPath()).toEqual('diaspora/renamed'),
          );

          expect(
            (await getReleaseConfig(projectFixture.id, 'gitlab'))?.updatedBy,
          ).toEqual('U1');
        });
      });

      it('keeps the stored path when the provider cannot give the project', async () => {
        await submitChange({ releaseChannelId: 'C9' });
        await waitFor(() => expect(postedMessages()).toHaveLength(4));

        expect(
          (await getReleaseConfig(projectFixture.id, 'gitlab'))?.projectPath,
        ).toEqual('diaspora/diaspora-project-site');
      });

      it('logs the change with the old and the new values', async () => {
        await submitChange({ releaseChannelId: 'C9' });

        expect(logger.info).toHaveBeenCalledWith(
          expect.objectContaining({
            action: 'changed',
            after: expect.objectContaining({ releaseChannelId: 'C9' }),
            before: expect.objectContaining({ releaseChannelId: CHANNEL_ID }),
            userId: 'U2',
          }),
          'Release configuration changed',
        );
      });

      it('refuses a release manager that does not declare the provider', async () => {
        const response = await submitChange({
          releaseManager: 'githubReleaseManager',
        });

        expect(response.body.errors).toEqual({
          [CHANGE_MANAGER_BLOCK]:
            '`githubReleaseManager` does not support GitLab projects.',
        });
      });

      it('keeps a release manager that does not declare the provider when the configuration already has it', async () => {
        await updateReleaseConfig(projectFixture.id, 'gitlab', {
          releaseManager: 'githubReleaseManager',
        });

        const response = await submitChange({
          releaseChannelId: CHANNEL_ID,
          releaseManager: 'githubReleaseManager',
          notificationChannelIds: ['C4'],
        });

        expect(response.status).toEqual(204);
        expect(
          (await getReleaseConfig(projectFixture.id, 'gitlab'))
            ?.notificationChannelIds,
        ).toEqual(['C4']);
      });

      it('refuses a release manager that is not installed even when the configuration already has it', async () => {
        await updateReleaseConfig(projectFixture.id, 'gitlab', {
          releaseManager: 'missingReleaseManager',
        });

        const response = await submitChange({
          releaseManager: 'missingReleaseManager',
        });

        expect(response.body.errors).toEqual({
          [CHANGE_MANAGER_BLOCK]:
            'This release manager is not installed. Choose another one.',
        });
      });

      it('shows that the configuration no longer exists when it was removed in the meantime', async () => {
        await removeReleaseConfig(projectFixture.id, 'gitlab');

        const response = await submitChange();

        expect(response.body.response_action).toEqual('update');
        expect(
          textOf(response.body.view, 'release-config-notice-block'),
        ).toEqual('This release configuration no longer exists.');
      });

      describe('while a release of the project is in progress', () => {
        beforeEach(async () => {
          await createRelease({
            description: '',
            failedDeployments: [],
            projectId: projectFixture.id,
            provider: 'gitlab',
            slackAuthor: slackUserFixture,
            startedDeployments: [],
            state: 'created',
            successfulDeployments: [],
            tagName: 'stable-1',
          });
        });

        it('refuses a change of release manager and names the release', async () => {
          const response = await submitChange({
            releaseChannelId: CHANNEL_ID,
            releaseManager: 'libraryReleaseManager',
          });

          expect(response.body.errors).toEqual({
            [CHANGE_MANAGER_BLOCK]:
              'Release `stable-1` is in progress. End or cancel it before changing this.',
          });
        });

        it('refuses a change of release channel and names the release', async () => {
          const response = await submitChange({ releaseChannelId: 'C9' });

          expect(response.body.errors).toEqual({
            [CHANGE_RELEASE_CHANNEL_BLOCK]:
              'Release `stable-1` is in progress. End or cancel it before changing this.',
          });
        });

        it('allows a change of notification channels', async () => {
          const response = await submitChange({
            notificationChannelIds: ['C4'],
            releaseChannelId: CHANNEL_ID,
          });

          expect(response.status).toEqual(204);
          expect(
            (await getReleaseConfig(projectFixture.id, 'gitlab'))
              ?.notificationChannelIds,
          ).toEqual(['C4']);
        });
      });
    });
  });

  describe('help command', () => {
    it('gives the two forms of the release configuration command', async () => {
      const response = await sendCommand('help');

      expect(response.body.text).toContain(
        '- /homer release config - Create, change or remove the release configuration of a project.\n' +
          '- /homer release config &lt;gitlab|github&gt; &lt;project_id|project_path&gt; - Open the release configuration of one project, from any channel.',
      );
    });
  });

  describe('in a channel that has a release configuration', () => {
    it('opens the configuration modal, not the release modal', async () => {
      await seedReleaseConfigs({
        projects: [
          {
            notificationChannelIds: [],
            projectId: 1,
            releaseChannelId: CHANNEL_ID,
            releaseManager: 'defaultReleaseManager',
          },
        ],
      });

      const response = await sendCommand('release config');

      expect(response.text).toEqual('');
      expect(lastUpdatedView().callback_id).toEqual('release-config-modal');
    });
  });
});
