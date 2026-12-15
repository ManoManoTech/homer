import type { DataReleaseConfig } from '@/core/typings/Data';

export function makeReleaseConfig(
  overrides: Partial<DataReleaseConfig> = {},
): DataReleaseConfig {
  return {
    createdBy: 'U1',
    hasReleasePipeline: true,
    notificationChannelIds: ['C2', 'C3'],
    projectId: 1,
    provider: 'gitlab',
    releaseChannelId: 'C1',
    releaseManager: 'defaultReleaseManager',
    releaseTagManager: 'semanticReleaseTagManager',
    updatedBy: 'U1',
    ...overrides,
  };
}
