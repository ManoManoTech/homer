import type {
  ActionsBlock,
  ContextBlock,
  ModalView,
  MrkdwnElement,
} from '@slack/web-api';
import request from 'supertest';
import { app } from '@/app';
import { CONFIG } from '@/config';
import { createReleaseConfig, getReleaseConfig } from '@/core/services/data';
import { slackBotWebClient } from '@/core/services/slack';
import { fillReleaseConfigProjectPaths } from '@/release/commands/config/utils/fillReleaseConfigProjectPaths';
import { projectFixture } from '../__fixtures__/projectFixture';
import { getSlackHeaders } from '../utils/getSlackHeaders';
import { makeReleaseConfig } from '../utils/makeReleaseConfig';
import { mockGitlabCall } from '../utils/mockGitlabCall';
import { waitFor } from '../utils/waitFor';

function setSearch(isOn: boolean) {
  (CONFIG as { releaseConfigSearch: boolean }).releaseConfigSearch = isOn;
}

async function openModal(): Promise<ModalView> {
  const body = {
    channel_id: 'C1',
    text: 'release config',
    trigger_id: 'triggerId',
  };
  const update = slackBotWebClient.views.update as jest.Mock;

  await request(app)
    .post('/api/v1/homer/command')
    .set(getSlackHeaders(body))
    .send(body);
  await waitFor(() => expect(update).toHaveBeenCalled());
  return update.mock.calls[update.mock.calls.length - 1][0].view;
}

/** The modal of these tests is opened in the channel C1. */
async function search(
  value: string,
  actionId = 'release-config-search-action',
) {
  const body = {
    payload: JSON.stringify({
      type: 'block_suggestion',
      action_id: actionId,
      block_id: 'release-config-search-block',
      value,
      view: { private_metadata: JSON.stringify({ channelId: 'C1' }) },
    }),
  };

  return request(app)
    .post('/api/v1/homer/interactive')
    .set(getSlackHeaders(body))
    .send(body);
}

function optionsOf(response: request.Response): [string, string][] {
  return response.body.options.map(
    ({ text, value }: { text: { text: string }; value: string }) => [
      text.text,
      value,
    ],
  );
}

describe('release > search of a release configuration', () => {
  beforeEach(() => {
    (slackBotWebClient.views.open as jest.Mock).mockResolvedValue({
      view: { id: 'viewId' },
    });
    (slackBotWebClient.views.update as jest.Mock).mockResolvedValue({
      ok: true,
    });
  });

  afterEach(() => {
    setSearch(false);
  });

  describe('field of the modal', () => {
    it('is not shown when the search is off', async () => {
      const view = await openModal();

      expect(
        view.blocks.find(({ block_id }) =>
          block_id?.startsWith('release-config-search-block'),
        ),
      ).toBeUndefined();
    });

    it('is a select that asks Homer for its options when the search is on', async () => {
      setSearch(true);

      const view = await openModal();
      const block = view.blocks.find(({ block_id }) =>
        block_id?.startsWith('release-config-search-block'),
      ) as ActionsBlock;

      expect(block.elements).toEqual([
        {
          type: 'external_select',
          action_id: 'release-config-search-action',
          min_query_length: 0,
          placeholder: {
            type: 'plain_text',
            text: 'Choose or find a configuration',
          },
        },
      ]);
    });

    it('replaces the list of the channel when the search is on', async () => {
      setSearch(true);
      await createReleaseConfig(makeReleaseConfig({ releaseChannelId: 'C1' }));

      const view = await openModal();

      expect(
        view.blocks.find(({ block_id }) =>
          block_id?.startsWith('release-config-load-block'),
        ),
      ).toBeUndefined();
    });

    it('says what to check when the search finds nothing at all', async () => {
      setSearch(true);

      const view = await openModal();
      const block = view.blocks.find(
        ({ block_id }) => block_id === 'release-config-search-hint-block',
      ) as ContextBlock;

      expect((block.elements[0] as MrkdwnElement).text).toEqual(
        'The list shows the projects of this channel. Type a project path or id to find a project of another channel. If the list never shows anything, ask the team that runs Homer to check its Slack settings.',
      );
    });
  });

  describe('options', () => {
    beforeEach(async () => {
      setSearch(true);
      await createReleaseConfig(
        makeReleaseConfig({ projectId: 1, projectPath: 'shop/Website' }),
      );
      await createReleaseConfig(
        makeReleaseConfig({
          description: 'Payment API',
          projectId: 2,
          provider: 'github',
        }),
      );
      await createReleaseConfig(
        makeReleaseConfig({ projectId: 345, projectPath: 'shop/api' }),
      );
    });

    it('holds the release configurations of the channel of the modal when nothing is typed', async () => {
      await createReleaseConfig(
        makeReleaseConfig({
          projectId: 9,
          projectPath: 'other/channel',
          releaseChannelId: 'C9',
        }),
      );

      expect(optionsOf(await search(''))).toEqual([
        ['Payment API · github 2', 'github:2'],
        ['shop/api · gitlab 345', '345'],
        ['shop/Website · gitlab 1', '1'],
      ]);
    });

    it('holds a release configuration of another channel when its path is typed', async () => {
      await createReleaseConfig(
        makeReleaseConfig({
          projectId: 9,
          projectPath: 'other/channel',
          releaseChannelId: 'C9',
        }),
      );

      expect(optionsOf(await search('other'))).toEqual([
        ['other/channel · gitlab 9', '9'],
      ]);
    });

    it('holds the release configurations whose project path contains the typed text, whatever the case', async () => {
      expect(optionsOf(await search('WEBSITE'))).toEqual([
        ['shop/Website · gitlab 1', '1'],
      ]);
    });

    it('holds the release configurations with no project path whose description contains the typed text', async () => {
      expect(optionsOf(await search('payment'))).toEqual([
        ['Payment API · github 2', 'github:2'],
      ]);
    });

    it('does not hold a release configuration for a text that is only in a description that the option does not show', async () => {
      await createReleaseConfig(
        makeReleaseConfig({
          description: 'bdx-homer sample project',
          projectId: 4,
          projectPath: 'me/bordeaux-io',
        }),
      );

      expect(optionsOf(await search('homer'))).toEqual([]);
    });

    it('holds the release configurations whose project id contains the typed text', async () => {
      expect(optionsOf(await search('345'))).toEqual([
        ['shop/api · gitlab 345', '345'],
      ]);
    });

    it('is sorted by label', async () => {
      expect(optionsOf(await search('p')).map(([label]) => label)).toEqual([
        'Payment API · github 2',
        'shop/api · gitlab 345',
        'shop/Website · gitlab 1',
      ]);
    });

    it('is empty when nothing matches', async () => {
      expect((await search('nothing')).body).toEqual({ options: [] });
    });

    it('holds 100 release configurations at most', async () => {
      await Promise.all(
        Array.from({ length: 120 }, (_, index) =>
          createReleaseConfig(
            makeReleaseConfig({
              projectId: 1000 + index,
              projectPath: `many/project-${index}`,
            }),
          ),
        ),
      );

      expect((await search('many')).body.options).toHaveLength(100);
    });

    it('has labels of 75 characters at most that still end with the provider and the id', async () => {
      await createReleaseConfig(
        makeReleaseConfig({
          projectId: 999,
          projectPath: `long/${'x'.repeat(100)}`,
        }),
      );

      const [[label]] = optionsOf(await search('long/'));

      expect(label.length).toBeLessThanOrEqual(75);
      expect(label.endsWith(' · gitlab 999')).toEqual(true);
    });

    it('is empty when the search is off', async () => {
      setSearch(false);

      expect((await search('shop')).body).toEqual({ options: [] });
    });

    it('is empty for a select that Homer does not know', async () => {
      expect((await search('shop', 'unknown-action')).body).toEqual({
        options: [],
      });
    });
  });

  it('loads the release configuration that is chosen in the search', async () => {
    setSearch(true);
    await createReleaseConfig(
      makeReleaseConfig({ projectId: 7, projectPath: 'shop/website' }),
    );
    const view = await openModal();
    const update = slackBotWebClient.views.update as jest.Mock;
    const updateCount = update.mock.calls.length;
    const body = {
      payload: JSON.stringify({
        type: 'block_actions',
        actions: [
          {
            action_id: 'release-config-search-action',
            selected_option: { value: '7' },
          },
        ],
        user: { id: 'U1' },
        view: { ...view, id: 'viewId', state: { values: {} } },
      }),
    };

    await request(app)
      .post('/api/v1/homer/interactive')
      .set(getSlackHeaders(body))
      .send(body);
    await waitFor(() =>
      expect(update.mock.calls.length).toBeGreaterThan(updateCount),
    );

    expect(
      update.mock.calls[update.mock.calls.length - 1][0].view.submit,
    ).toEqual({
      type: 'plain_text',
      text: 'Save',
    });
  });

  it('shows the loaded release configuration as the choice of the select, for a project of another channel too', async () => {
    setSearch(true);
    await createReleaseConfig(
      makeReleaseConfig({
        projectId: 7,
        projectPath: 'shop/website',
        releaseChannelId: 'C9',
      }),
    );
    const view = await openModal();
    const update = slackBotWebClient.views.update as jest.Mock;
    const updateCount = update.mock.calls.length;
    const body = {
      payload: JSON.stringify({
        type: 'block_actions',
        actions: [
          {
            action_id: 'release-config-search-action',
            selected_option: { value: '7' },
          },
        ],
        user: { id: 'U1' },
        view: { ...view, id: 'viewId', state: { values: {} } },
      }),
    };

    await request(app)
      .post('/api/v1/homer/interactive')
      .set(getSlackHeaders(body))
      .send(body);
    await waitFor(() =>
      expect(update.mock.calls.length).toBeGreaterThan(updateCount),
    );
    const loadedView: ModalView =
      update.mock.calls[update.mock.calls.length - 1][0].view;
    const block = loadedView.blocks.find(({ block_id }) =>
      block_id?.startsWith('release-config-search-block'),
    ) as ActionsBlock;

    expect(
      (block.elements[0] as { initial_option?: unknown }).initial_option,
    ).toEqual({
      text: { type: 'plain_text', text: 'shop/website · gitlab 7' },
      value: '7',
    });
  });

  describe('fill of the project paths', () => {
    it('stores the path of a project whose configuration has none', async () => {
      mockGitlabCall(`/projects/${projectFixture.id}`, projectFixture);
      await createReleaseConfig(
        makeReleaseConfig({ projectId: projectFixture.id }),
      );

      await fillReleaseConfigProjectPaths();

      expect(
        (await getReleaseConfig(projectFixture.id, 'gitlab'))?.projectPath,
      ).toEqual('diaspora/diaspora-project-site');
    });

    it('does not change who updated the configuration', async () => {
      mockGitlabCall(`/projects/${projectFixture.id}`, projectFixture);
      await createReleaseConfig(
        makeReleaseConfig({ projectId: projectFixture.id, updatedBy: 'U9' }),
      );

      await fillReleaseConfigProjectPaths();

      expect(
        (await getReleaseConfig(projectFixture.id, 'gitlab'))?.updatedBy,
      ).toEqual('U9');
    });

    it('keeps a path that a configuration already has', async () => {
      await createReleaseConfig(
        makeReleaseConfig({
          projectId: projectFixture.id,
          projectPath: 'kept/path',
        }),
      );

      await fillReleaseConfigProjectPaths();

      expect(
        (await getReleaseConfig(projectFixture.id, 'gitlab'))?.projectPath,
      ).toEqual('kept/path');
    });

    it('goes on with the other projects when one project cannot be read', async () => {
      mockGitlabCall(`/projects/${projectFixture.id}`, projectFixture);
      await createReleaseConfig(makeReleaseConfig({ projectId: 404404 }));
      await createReleaseConfig(
        makeReleaseConfig({ projectId: projectFixture.id }),
      );

      await fillReleaseConfigProjectPaths();

      expect(
        (await getReleaseConfig(projectFixture.id, 'gitlab'))?.projectPath,
      ).toEqual('diaspora/diaspora-project-site');
      expect(
        (await getReleaseConfig(404404, 'gitlab'))?.projectPath,
      ).toBeUndefined();
    });
  });
});
