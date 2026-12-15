import { getReleaseConfigs } from '@/core/services/data';
import type { DataReleaseConfig } from '@/core/typings/Data';

jest.mock('@root/config/homer/projects.json', () => ({
  projects: [
    {
      notificationChannelIds: ['C2'],
      projectId: 42,
      releaseChannelId: 'C1',
      releaseManager: 'defaultReleaseManager',
    },
  ],
}));

describe('start', () => {
  let releaseConfigsAfterStart: DataReleaseConfig[];

  // The setup of the test suite starts Homer, then empties the database
  // before each test: the rows must be read before that.
  beforeAll(async () => {
    releaseConfigsAfterStart = await getReleaseConfigs();
  });

  it('imports the release configuration file into the database', () => {
    expect(releaseConfigsAfterStart).toEqual([
      {
        createdBy: 'projects.json',
        hasReleasePipeline: true,
        notificationChannelIds: ['C2'],
        projectId: 42,
        provider: 'gitlab',
        releaseChannelId: 'C1',
        releaseManager: 'defaultReleaseManager',
        updatedBy: 'projects.json',
      },
    ]);
  });
});
