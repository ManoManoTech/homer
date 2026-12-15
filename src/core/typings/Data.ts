import type { ProviderType } from '@/core/typings/Provider';
import type { SlackUser } from '@/core/typings/SlackUser';
import type { ReleaseDeploymentInfo } from '@/release/typings/ReleaseDeploymentInfo';
import type { ReleaseState } from '@/release/typings/ReleaseState';

export interface DataProject {
  channelId: string;
  projectId: number;
  provider: ProviderType;
  /** `owner/name` of a GitHub repository, refreshed from webhooks. */
  repoSlug?: string | null;
}

export interface DataRelease {
  description: string;
  failedDeployments: ReleaseDeploymentInfo[];
  projectId: number;
  /** Missing on releases created before GitHub support: they are GitLab. */
  provider?: ProviderType;
  slackAuthor: SlackUser;
  startedDeployments: ReleaseDeploymentInfo[];
  state: ReleaseState;
  successfulDeployments: ReleaseDeploymentInfo[];
  tagName: string;
  ts?: string;
}

export interface DataReleaseInternal
  extends Omit<
    DataRelease,
    | 'failedDeployments'
    | 'slackAuthor'
    | 'startedDeployments'
    | 'successfulDeployments'
  > {
  failedDeployments: string; // stored as json
  slackAuthor: string; // stored as json
  startedDeployments: string; // stored as json
  successfulDeployments: string; // stored as json
}

export interface DataReleaseConfig {
  /** Slack user id, or `projects.json` for a configuration imported from it. */
  createdBy: string;
  description?: string | null;
  hasReleasePipeline: boolean;
  notificationChannelIds: string[];
  projectId: number;
  /** `group/project` or `owner/name` at the last save: a label, not a key. */
  projectPath?: string | null;
  provider: ProviderType;
  releaseChannelId: string;
  releaseManager: string;
  releaseTagManager?: string | null;
  updatedBy: string;
}

export interface DataReleaseConfigInternal
  extends Omit<DataReleaseConfig, 'notificationChannelIds'> {
  notificationChannelIds: string; // stored as json
}

export interface DataReview {
  channelId: string;
  mergeRequestIid: number;
  projectId: number;
  provider: ProviderType;
  /** `owner/name` of a GitHub repository, refreshed from webhooks. */
  repoSlug?: string | null;
  ts: string;
}

export type DatabaseEntry<DataType> = DataType & {
  id: number;
  createdAt: string;
  updatedAt: string;
};
