import { importReleaseConfigs } from '@/release/utils/importReleaseConfigs';
import { projectFixture } from '../__fixtures__/projectFixture';

export const defaultReleaseConfigFile = {
  projects: [
    {
      description: 'project_example',
      notificationChannelIds: ['C0XXXXXXXXX'],
      projectId: projectFixture.id,
      releaseChannelId: 'C0XXXXXXXXX',
      releaseManager: 'defaultReleaseManager',
      releaseTagManager: 'stableDateReleaseTagManager',
    },
  ],
};

export async function seedReleaseConfigs(
  file: unknown = defaultReleaseConfigFile,
): Promise<void> {
  await importReleaseConfigs(file);
}
