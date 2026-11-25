import type { PlainTextOption } from '@slack/web-api';
import { CONFIG } from '@/config';
import { getReleaseConfigs } from '@/core/services/data';
import { formatProjectRef } from '@/core/utils/projectRef';
import {
  SLACK_OPTION_TEXT_MAX_LENGTH,
  truncateProjectPath,
} from '@/core/utils/truncateProjectPath';

const SLACK_MAX_OPTIONS = 100;

/**
 * The release configurations whose option contains the typed text: the path
 * of the project (its description when it has no path), its provider or its
 * id. Only what the option shows is searched, so that a user sees why an
 * option is there. The rows are filtered in memory: an installation has a few
 * hundred of them at most.
 */
export async function searchReleaseConfigOptions(
  query: string,
): Promise<PlainTextOption[]> {
  if (!CONFIG.releaseConfigSearch) {
    return [];
  }
  const text = String(query ?? '').toLowerCase();

  return (await getReleaseConfigs())
    .map(({ description, projectId, projectPath, provider }) => {
      const name = projectPath || description || 'project';
      const suffix = ` · ${provider} ${projectId}`;

      return {
        isMatch: `${name}${suffix}`.toLowerCase().includes(text),
        option: {
          text: {
            type: 'plain_text' as const,
            // The provider and the id tell two projects of the same name
            // apart, so the name is what gets cut.
            text: `${truncateProjectPath(
              name,
              SLACK_OPTION_TEXT_MAX_LENGTH - suffix.length,
            )}${suffix}`,
          },
          value: formatProjectRef({ projectId, provider }),
        },
      };
    })
    .filter(({ isMatch }) => isMatch)
    .map(({ option }) => option)
    .sort((a, b) => a.text.text.localeCompare(b.text.text))
    .slice(0, SLACK_MAX_OPTIONS);
}
