import { createReleaseConfig } from '@/core/services/data';
import { stableDateReleaseTagManager } from '@/release/commands/create/managers/stableDateReleaseTagManager';
import ConfigHelper from '@/release/utils/ConfigHelper';
import defaultReleaseManager from '@root/plugins/release/defaultReleaseManager';
import githubReleaseManager from '@root/plugins/release/githubReleaseManager';
import { makeReleaseConfig } from '../../utils/makeReleaseConfig';

describe('ConfigHelper', () => {
  it('reads the release configuration of a project from the database', async () => {
    await createReleaseConfig(
      makeReleaseConfig({
        hasReleasePipeline: false,
        releaseTagManager: 'stableDateReleaseTagManager',
      }),
    );

    expect(await ConfigHelper.getProjectReleaseConfig(1)).toEqual({
      hasReleasePipeline: false,
      notificationChannelIds: ['C2', 'C3'],
      projectId: 1,
      provider: 'gitlab',
      releaseChannelId: 'C1',
      releaseManager: defaultReleaseManager,
      releaseTagManager: stableDateReleaseTagManager,
    });
  });

  it('sees a release configuration created after an earlier read', async () => {
    await createReleaseConfig(makeReleaseConfig({ projectId: 1 }));
    await ConfigHelper.getProjectReleaseConfig(1);

    await createReleaseConfig(makeReleaseConfig({ projectId: 2 }));

    expect(await ConfigHelper.hasProjectReleaseConfig(2)).toEqual(true);
  });

  it('reads the release configuration of the given provider when two projects share an id', async () => {
    await createReleaseConfig(makeReleaseConfig());
    await createReleaseConfig(
      makeReleaseConfig({
        provider: 'github',
        releaseManager: 'githubReleaseManager',
      }),
    );

    expect(
      (await ConfigHelper.getProjectReleaseConfig(1, 'github')).releaseManager,
    ).toBe(githubReleaseManager);
  });

  it('refuses to read the release configuration of a project that has none', async () => {
    await expect(ConfigHelper.getProjectReleaseConfig(999)).rejects.toThrow(
      'Unable to find release config for project 999',
    );
  });

  it('reports no release configuration for a project that has none', async () => {
    expect(await ConfigHelper.hasProjectReleaseConfig(999)).toEqual(false);
  });

  it('lists only the release configurations of the given channel', async () => {
    await createReleaseConfig(makeReleaseConfig({ projectId: 1 }));
    await createReleaseConfig(
      makeReleaseConfig({ projectId: 2, releaseChannelId: 'C9' }),
    );

    expect(
      (await ConfigHelper.getChannelProjectReleaseConfigs('C1')).map(
        ({ projectId }) => projectId,
      ),
    ).toEqual([1]);
  });

  it('reports no release configuration for a channel that has none', async () => {
    await createReleaseConfig(makeReleaseConfig());

    expect(await ConfigHelper.hasChannelReleaseConfigs('C9')).toEqual(false);
  });

  describe('with a release manager that is not installed', () => {
    beforeEach(async () => {
      await createReleaseConfig(makeReleaseConfig({ projectId: 1 }));
      await createReleaseConfig(
        makeReleaseConfig({
          projectId: 2,
          releaseManager: 'missingReleaseManager',
        }),
      );
    });

    it('still reads the release configuration of another project', async () => {
      expect(
        (await ConfigHelper.getProjectReleaseConfig(1)).releaseManager,
      ).toBe(defaultReleaseManager);
    });

    it('refuses to read the release configuration and names the release manager', async () => {
      await expect(ConfigHelper.getProjectReleaseConfig(2)).rejects.toThrow(
        'The release manager "missingReleaseManager" of gitlab project 2 is not installed.',
      );
    });

    it('reports no usable release configuration for the project', async () => {
      expect(await ConfigHelper.hasProjectReleaseConfig(2)).toEqual(false);
    });

    it('leaves the project out of the release configurations of its channel', async () => {
      expect(
        (await ConfigHelper.getChannelProjectReleaseConfigs('C1')).map(
          ({ projectId }) => projectId,
        ),
      ).toEqual([1]);
    });
  });

  it('does not load a release manager from outside the plugin directory', async () => {
    await createReleaseConfig(
      makeReleaseConfig({
        releaseManager:
          '../../__tests__/__fixtures__/plugins/release/validManager',
      }),
    );

    await expect(ConfigHelper.getProjectReleaseConfig(1)).rejects.toThrow(
      'is not installed.',
    );
  });
});
