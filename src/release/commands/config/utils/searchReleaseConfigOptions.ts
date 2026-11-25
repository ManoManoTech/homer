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
 * The release configurations whose project path, description or project id
 * contains the typed text. The rows are filtered in memory: an installation
 * has a few hundred of them at most.
 */
export async function searchReleaseConfigOptions(
  query: string,
): Promise<PlainTextOption[]> {
  if (!CONFIG.releaseConfigSearch) {
    return [];
  }
  const text = String(query ?? '').toLowerCase();

  return (await getReleaseConfigs())
    .filter(({ description, projectId, projectPath }) =>
      [projectPath, description, String(projectId)].some((value) =>
        value?.toLowerCase().includes(text),
      ),
    )
    .map(({ description, projectId, projectPath, provider }) => {
      const suffix = ` · ${provider} ${projectId}`;

      return {
        text: {
          type: 'plain_text' as const,
          // The provider and the id tell two projects of the same name apart,
          // so the name is what gets cut.
          text: `${truncateProjectPath(
            projectPath || description || 'project',
            SLACK_OPTION_TEXT_MAX_LENGTH - suffix.length,
          )}${suffix}`,
        },
        value: formatProjectRef({ projectId, provider }),
      };
    })
    .sort((a, b) => a.text.text.localeCompare(b.text.text))
    .slice(0, SLACK_MAX_OPTIONS);
}
