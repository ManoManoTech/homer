import type {
  ActionsBlock,
  Button,
  Checkboxes,
  InputBlock,
  ModalView,
  PlainTextInput,
  SectionBlock,
  StaticSelect,
} from '@slack/web-api';
import request from 'supertest';
import { app } from '@/app';
import { createReleaseConfig, getReleaseConfig } from '@/core/services/data';
import { logger } from '@/core/services/logger';
import { slackBotWebClient } from '@/core/services/slack';
import { projectFixture } from '../__fixtures__/projectFixture';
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

async function sendCommand(text: string) {
  const body = { channel_id: CHANNEL_ID, text, trigger_id: 'triggerId' };

  return request(app)
    .post('/api/v1/homer/command')
    .set(getSlackHeaders(body))
    .send(body);
}

async function openModal(): Promise<ModalView> {
  await sendCommand('release config');
  return lastUpdatedView();
}

async function clickNewConfiguration(
  provider: 'gitlab' | 'github',
  view: ModalView,
): Promise<ModalView> {
  const body = {
    payload: JSON.stringify({
      type: 'block_actions',
      actions: [
        { action_id: `release-config-new-${provider}-action`, value: provider },
      ],
      view: { ...view, id: 'viewId', state: { values: {} } },
    }),
  };
  const updateCount = (slackBotWebClient.views.update as jest.Mock).mock.calls
    .length;

  await request(app)
    .post('/api/v1/homer/interactive')
    .set(getSlackHeaders(body))
    .send(body);
  await waitFor(() => {
    expect(
      (slackBotWebClient.views.update as jest.Mock).mock.calls.length,
    ).toBeGreaterThan(updateCount);
  });

  return lastUpdatedView();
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
  notificationChannelIds?: string;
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

async function submitNewConfiguration(
  form: SubmittedForm = {},
  privateMetadata: Record<string, unknown> = {
    channelId: CHANNEL_ID,
    newConfigurationProvider: 'gitlab',
  },
) {
  const {
    description,
    hasReleasePipeline = true,
    notificationChannelIds = 'C2, C3',
    project = `${projectFixture.id}`,
    releaseChannelId = 'C1',
    releaseManager = 'defaultReleaseManager',
    releaseTagManager = 'semanticReleaseTagManager',
  } = form;
  const selected = (value: string) =>
    value === '' ? null : { text: { type: 'plain_text', text: value }, value };
  const body = {
    payload: JSON.stringify({
      type: 'view_submission',
      user: { id: 'U1' },
      view: {
        callback_id: 'release-config-modal',
        private_metadata: JSON.stringify(privateMetadata),
        state: {
          values: {
            [PROJECT_BLOCK]: {
              'release-config-project-input': { value: project },
            },
            [MANAGER_BLOCK]: {
              'release-config-manager-input': {
                selected_option: selected(releaseManager),
              },
            },
            [TAG_MANAGER_BLOCK]: {
              'release-config-tag-manager-input': {
                selected_option: selected(releaseTagManager),
              },
            },
            [RELEASE_CHANNEL_BLOCK]: {
              'release-config-release-channel-input': {
                value: releaseChannelId,
              },
            },
            [NOTIFICATION_CHANNELS_BLOCK]: {
              'release-config-notification-channels-input': {
                value:
                  notificationChannelIds === '' ? null : notificationChannelIds,
              },
            },
            'release-config-options-block-new-gitlab': {
              'release-config-options-input': {
                selected_options: hasReleasePipeline
                  ? [{ value: 'hasReleasePipeline' }]
                  : [],
              },
            },
            'release-config-description-block-new-gitlab': {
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
        elementOf<PlainTextInput>(view, 'release-config-release-channel-block')
          .initial_value,
      ).toEqual(CHANNEL_ID);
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
      mockGitlabCall('/projects?search=diaspora%2Fdiaspora-project-site', [
        projectFixture,
      ]);

      await submitNewConfiguration({
        project: 'diaspora/diaspora-project-site',
      });

      expect(await getReleaseConfig(projectFixture.id, 'gitlab')).toBeDefined();
    });

    it('stores the project whose path is exactly the given one when several match', async () => {
      mockGitlabCall('/projects?search=diaspora%2Fdiaspora-project-site', [
        {
          ...projectFixture,
          id: 7,
          path_with_namespace: 'diaspora/diaspora-project-site-fork',
        },
        projectFixture,
      ]);

      await submitNewConfiguration({
        project: 'diaspora/diaspora-project-site',
      });

      expect(await getReleaseConfig(projectFixture.id, 'gitlab')).toBeDefined();
      expect(await getReleaseConfig(7, 'gitlab')).toBeUndefined();
    });

    it('stores no notification channel when the field is empty', async () => {
      await submitNewConfiguration({ notificationChannelIds: '' });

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

    it('refuses a release channel that is not a channel id', async () => {
      const response = await submitNewConfiguration({
        releaseChannelId: '#releases',
      });

      expect(response.body.errors).toEqual({
        [RELEASE_CHANNEL_BLOCK]:
          'This is not a channel id. Open the channel details in Slack and copy the id at the bottom.',
      });
    });

    it('refuses a notification channel that is not a channel id and names it', async () => {
      const response = await submitNewConfiguration({
        notificationChannelIds: 'C2, team-a',
      });

      expect(response.body.errors).toEqual({
        [NOTIFICATION_CHANNELS_BLOCK]:
          '`team-a` is not a channel id. Separate ids with commas.',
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
      await submitNewConfiguration({ notificationChannelIds: 'C1, C2' });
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
        'The release configuration of project `diaspora/diaspora-project-site` is saved, but Homer could not post in <#C2>. Check that the id is right and that Homer is a member of the channel.',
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
