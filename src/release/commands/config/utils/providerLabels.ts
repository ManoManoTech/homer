import { isGithubConfigured } from '@/core/services/github';
import { escapeText } from '@/core/services/slack';
import type { DataReleaseConfig } from '@/core/typings/Data';
import type { ProviderType } from '@/core/typings/Provider';

export const PROVIDER_LABELS: Record<ProviderType, string> = {
  gitlab: 'GitLab',
  github: 'GitHub',
};

/** The providers that this installation of Homer can call. */
export function listAvailableProviders(): ProviderType[] {
  return isGithubConfigured() ? ['gitlab', 'github'] : ['gitlab'];
}

/** The path of a project, or its id while the path is not known, for a Slack text. */
export function getProjectName({
  projectId,
  projectPath,
}: Pick<DataReleaseConfig, 'projectId' | 'projectPath'>): string {
  return escapeText(projectPath ?? String(projectId));
}
