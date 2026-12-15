import {
  addProjectToChannel,
  addReviewToChannel,
  createRelease,
  createReleaseConfig,
  getProjectReleases,
  getProjectsByChannelId,
  getReleaseConfig,
  getReleaseConfigs,
  getReleaseConfigsByChannelId,
  hasReleaseConfigImport,
  recordReleaseConfigImport,
  removeReleaseConfig,
  removeReviewsByMergeRequestIid,
  updateRelease,
  updateReleaseConfig,
} from '@/core/services/data';
import type { DataRelease } from '@/core/typings/Data';
import { slackUserFixture } from '@root/__tests__/__fixtures__/slackUserFixture';
import { makeReleaseConfig } from '@root/__tests__/utils/makeReleaseConfig';

const makeRelease = (overrides: Partial<DataRelease> = {}): DataRelease => ({
  description: 'test release',
  failedDeployments: [],
  projectId: 1,
  slackAuthor: slackUserFixture,
  startedDeployments: [],
  state: 'created',
  successfulDeployments: [],
  tagName: 'v1.0.0',
  ...overrides,
});

function pushRawReleaseEntry(
  releaseModel: any,
  values: Record<string, unknown>,
) {
  releaseModel.entries.push({
    // The column defaults to GitLab, so a stored row always has a provider.
    values: { provider: 'gitlab', ...values },
    toJSON() {
      return this.values;
    },
    async update(newValues: Record<string, unknown>) {
      this.values = { ...this.values, ...newValues };
      return this;
    },
  });
}

describe('data service', () => {
  it('should create a review then update it on subsequent call', async () => {
    const review = {
      channelId: 'C1',
      mergeRequestIid: 42,
      projectId: 1,
      ts: 'ts1',
    };

    await addReviewToChannel(review);
    await addReviewToChannel({ ...review, ts: 'ts2' });

    const { hasModelEntry } = (await import('sequelize')) as any;
    expect(await hasModelEntry('Review', { ...review, ts: 'ts2' })).toBe(true);
  });

  it('removes only the target project reviews when two projects share a merge request iid', async () => {
    const sharedIid = 42;

    // Project 1 has the merge request shared across two channels.
    await addReviewToChannel({
      channelId: 'C1',
      mergeRequestIid: sharedIid,
      projectId: 1,
      ts: 'ts-p1-a',
    });
    await addReviewToChannel({
      channelId: 'C2',
      mergeRequestIid: sharedIid,
      projectId: 1,
      ts: 'ts-p1-b',
    });
    // A different project happens to reuse the same iid.
    await addReviewToChannel({
      channelId: 'C3',
      mergeRequestIid: sharedIid,
      projectId: 2,
      ts: 'ts-p2',
    });

    await removeReviewsByMergeRequestIid(1, sharedIid, 'gitlab');

    const { hasModelEntry } = (await import('sequelize')) as any;
    expect(
      await hasModelEntry('Review', {
        mergeRequestIid: sharedIid,
        projectId: 1,
      }),
    ).toBe(false);
    expect(
      await hasModelEntry('Review', {
        mergeRequestIid: sharedIid,
        projectId: 2,
        ts: 'ts-p2',
      }),
    ).toBe(true);
  });

  it('returns only the projects of the given channel', async () => {
    await addProjectToChannel({ channelId: 'C1', projectId: 1 });
    await addProjectToChannel({ channelId: 'C2', projectId: 2 });

    const projects = await getProjectsByChannelId('C1');

    expect(projects.map(({ projectId }) => projectId)).toEqual([1]);
  });

  it('returns only the releases of the given project', async () => {
    await createRelease(makeRelease({ projectId: 1, tagName: 'v1.0.0' }));
    await createRelease(makeRelease({ projectId: 2, tagName: 'v9.0.0' }));

    const releases = await getProjectReleases(1);

    expect(releases.map((r) => r.tagName)).toEqual(['v1.0.0']);
  });

  it('should return all releases for a project', async () => {
    await createRelease(makeRelease({ tagName: 'v1.0.0' }));
    await createRelease(makeRelease({ tagName: 'v2.0.0' }));

    const releases = await getProjectReleases(1);

    expect(releases.map((r) => r.tagName)).toEqual(['v1.0.0', 'v2.0.0']);
  });

  it('should throw when updating a non-existent release', async () => {
    await expect(updateRelease(999, 'nonexistent', (r) => r)).rejects.toThrow(
      'Unable to find release nonexistent',
    );
  });

  it('should convert old string array deployment format to structured objects', async () => {
    const { Sequelize: SequelizeMock } = (await import('sequelize')) as any;

    pushRawReleaseEntry(SequelizeMock.models.Release, {
      projectId: 50,
      tagName: 'v-old',
      description: 'old release',
      state: 'created',
      failedDeployments: JSON.stringify(['staging', 'production']),
      slackAuthor: JSON.stringify(slackUserFixture),
      startedDeployments: JSON.stringify([]),
      successfulDeployments: JSON.stringify([]),
    });

    const [release] = await getProjectReleases(50);

    expect(release.failedDeployments).toEqual([
      { environment: 'staging', date: undefined },
      { environment: 'production', date: undefined },
    ]);
  });

  it('should return empty array when deployment field is null', async () => {
    const { Sequelize: SequelizeMock } = (await import('sequelize')) as any;

    pushRawReleaseEntry(SequelizeMock.models.Release, {
      projectId: 70,
      tagName: 'v-null-deploy',
      description: 'release with null deployments',
      state: 'created',
      failedDeployments: null,
      slackAuthor: JSON.stringify(slackUserFixture),
      startedDeployments: JSON.stringify([]),
      successfulDeployments: JSON.stringify([]),
    });

    const [release] = await getProjectReleases(70);

    expect(release.failedDeployments).toEqual([]);
  });

  it('should return empty array when deployment array contains unexpected types', async () => {
    const { Sequelize: SequelizeMock } = (await import('sequelize')) as any;

    pushRawReleaseEntry(SequelizeMock.models.Release, {
      projectId: 80,
      tagName: 'v-unexpected-type',
      description: 'release with unexpected deployment types',
      state: 'created',
      failedDeployments: JSON.stringify([123, 456]),
      slackAuthor: JSON.stringify(slackUserFixture),
      startedDeployments: JSON.stringify([]),
      successfulDeployments: JSON.stringify([]),
    });

    const [release] = await getProjectReleases(80);

    expect(release.failedDeployments).toEqual([]);
  });

  it('should fallback to empty array when deployment JSON is invalid', async () => {
    const { Sequelize: SequelizeMock } = (await import('sequelize')) as any;

    pushRawReleaseEntry(SequelizeMock.models.Release, {
      projectId: 60,
      tagName: 'v-bad',
      description: 'bad release',
      state: 'created',
      failedDeployments: '{invalid json',
      slackAuthor: JSON.stringify(slackUserFixture),
      startedDeployments: JSON.stringify([]),
      successfulDeployments: JSON.stringify([]),
    });

    const [release] = await getProjectReleases(60);

    expect(release.failedDeployments).toEqual([]);
  });

  describe('release configurations', () => {
    it('reads back a created release configuration with its notification channels as a list', async () => {
      await createReleaseConfig(
        makeReleaseConfig({ description: 'my service', projectPath: 'g/p' }),
      );

      expect(await getReleaseConfig(1, 'gitlab')).toEqual({
        createdBy: 'U1',
        description: 'my service',
        hasReleasePipeline: true,
        notificationChannelIds: ['C2', 'C3'],
        projectId: 1,
        projectPath: 'g/p',
        provider: 'gitlab',
        releaseChannelId: 'C1',
        releaseManager: 'defaultReleaseManager',
        releaseTagManager: 'semanticReleaseTagManager',
        updatedBy: 'U1',
      });
    });

    it('returns no release configuration for a project that has none', async () => {
      await createReleaseConfig(makeReleaseConfig({ projectId: 1 }));

      expect(await getReleaseConfig(2, 'gitlab')).toBeUndefined();
    });

    it('keeps the release configurations of a GitLab and a GitHub project with the same id apart', async () => {
      await createReleaseConfig(
        makeReleaseConfig({ provider: 'gitlab', releaseChannelId: 'C-GL' }),
      );
      await createReleaseConfig(
        makeReleaseConfig({ provider: 'github', releaseChannelId: 'C-GH' }),
      );

      expect((await getReleaseConfig(1, 'gitlab'))?.releaseChannelId).toBe(
        'C-GL',
      );
      expect((await getReleaseConfig(1, 'github'))?.releaseChannelId).toBe(
        'C-GH',
      );
    });

    it('lists every release configuration', async () => {
      await createReleaseConfig(makeReleaseConfig({ projectId: 1 }));
      await createReleaseConfig(makeReleaseConfig({ projectId: 2 }));

      const configs = await getReleaseConfigs();

      expect(configs.map(({ projectId }) => projectId)).toEqual([1, 2]);
      expect(configs[0].notificationChannelIds).toEqual(['C2', 'C3']);
    });

    it('changes only the given fields of a release configuration', async () => {
      await createReleaseConfig(makeReleaseConfig());

      await updateReleaseConfig(1, 'gitlab', {
        notificationChannelIds: ['C9'],
        updatedBy: 'U2',
      });

      expect(await getReleaseConfig(1, 'gitlab')).toEqual({
        createdBy: 'U1',
        hasReleasePipeline: true,
        notificationChannelIds: ['C9'],
        projectId: 1,
        provider: 'gitlab',
        releaseChannelId: 'C1',
        releaseManager: 'defaultReleaseManager',
        releaseTagManager: 'semanticReleaseTagManager',
        updatedBy: 'U2',
      });
    });

    it('lists only the release configurations of the given release channel', async () => {
      await createReleaseConfig(makeReleaseConfig({ projectId: 1 }));
      await createReleaseConfig(
        makeReleaseConfig({ projectId: 2, releaseChannelId: 'C9' }),
      );

      expect(
        (await getReleaseConfigsByChannelId('C9')).map(
          ({ projectId }) => projectId,
        ),
      ).toEqual([2]);
    });

    it('leaves a release configuration that cannot be read out of the lists', async () => {
      const { Sequelize: SequelizeMock } = (await import('sequelize')) as any;

      await createReleaseConfig(makeReleaseConfig({ projectId: 1 }));
      pushRawReleaseEntry(SequelizeMock.models.ReleaseConfig, {
        ...makeReleaseConfig({ projectId: 2 }),
        notificationChannelIds: 'not json',
      });

      expect(
        (await getReleaseConfigs()).map(({ projectId }) => projectId),
      ).toEqual([1]);
      expect(
        (await getReleaseConfigsByChannelId('C1')).map(
          ({ projectId }) => projectId,
        ),
      ).toEqual([1]);
    });

    it('reports no import of the release configuration file before one is recorded', async () => {
      expect(await hasReleaseConfigImport()).toEqual(false);
    });

    it('reports the import of the release configuration file after it is recorded', async () => {
      await recordReleaseConfigImport('projects.json');

      expect(await hasReleaseConfigImport()).toEqual(true);
    });

    it('keeps a field that is given as undefined', async () => {
      await createReleaseConfig(makeReleaseConfig({ description: 'Website' }));

      await updateReleaseConfig(1, 'gitlab', {
        description: undefined,
        releaseChannelId: undefined,
        updatedBy: 'U2',
      });

      expect(await getReleaseConfig(1, 'gitlab')).toMatchObject({
        description: 'Website',
        releaseChannelId: 'C1',
        updatedBy: 'U2',
      });
    });

    it('does not change the release configuration of the same id on the other provider', async () => {
      await createReleaseConfig(makeReleaseConfig({ provider: 'gitlab' }));
      await createReleaseConfig(makeReleaseConfig({ provider: 'github' }));

      await updateReleaseConfig(1, 'github', {
        releaseChannelId: 'C-NEW',
        updatedBy: 'U2',
      });

      expect((await getReleaseConfig(1, 'gitlab'))?.releaseChannelId).toBe(
        'C1',
      );
    });

    it('refuses to change a release configuration that does not exist', async () => {
      await expect(
        updateReleaseConfig(999, 'gitlab', { updatedBy: 'U2' }),
      ).rejects.toThrow('Unable to find release config for gitlab project 999');
    });

    it('removes the release configuration of one provider only', async () => {
      await createReleaseConfig(makeReleaseConfig({ provider: 'gitlab' }));
      await createReleaseConfig(makeReleaseConfig({ provider: 'github' }));

      await removeReleaseConfig(1, 'gitlab');

      expect(await getReleaseConfig(1, 'gitlab')).toBeUndefined();
      expect(await getReleaseConfig(1, 'github')).toBeDefined();
    });
  });
});
