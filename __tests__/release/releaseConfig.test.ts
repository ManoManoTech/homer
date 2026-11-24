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
import { slackBotWebClient } from '@/core/services/slack';
import { getSlackHeaders } from '../utils/getSlackHeaders';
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
