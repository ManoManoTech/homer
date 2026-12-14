import type { PlainTextOption } from '@slack/web-api';
import { CONFIG } from '@/config';
import {
  getReleaseConfigs,
  getReleaseConfigsByChannelId,
} from '@/core/services/data';
import type { DataReleaseConfig } from '@/core/typings/Data';
import { formatProjectRef } from '@/core/utils/projectRef';
import {
  SLACK_OPTION_TEXT_MAX_LENGTH,
  truncateProjectPath,
} from '@/core/utils/truncateProjectPath';

export const SLACK_MAX_OPTIONS = 100;

/**
 * The options of the select of the release configuration modal.
 *
 * With no typed text: the release configurations of the channel of the modal.
 * With a typed text: the release configurations of any channel whose option
 * contains it. Only what the option shows is searched (the path of the
 * project, or its description when it has no path, its provider and its id),
 * so that a user sees why an option is there. The rows are filtered in
 * memory: an installation has a few hundred of them at most.
 */
export async function searchReleaseConfigOptions(
  query: string,
  channelId: string | undefined,
): Promise<PlainTextOption[]> {
  if (!CONFIG.releaseConfigSearch) {
    return [];
  }
  const text = String(query ?? '')
    .trim()
    .toLowerCase();
  let options: PlainTextOption[];

  if (text !== '') {
    options = (await getReleaseConfigs())
      // The full label is searched, not the one that is cut for Slack.
      .filter((releaseConfig) =>
        getLabelParts(releaseConfig).join('').toLowerCase().includes(text),
      )
      .map(buildReleaseConfigOption);
  } else if (channelId !== undefined) {
    options = (await getReleaseConfigsByChannelId(channelId)).map(
      buildReleaseConfigOption,
    );
  } else {
    options = [];
  }
  return options
    .sort((a, b) => a.text.text.localeCompare(b.text.text))
    .slice(0, SLACK_MAX_OPTIONS);
}

export function buildReleaseConfigOption(
  releaseConfig: DataReleaseConfig,
): PlainTextOption {
  const [name, suffix] = getLabelParts(releaseConfig);

  return {
    text: {
      type: 'plain_text',
      // The provider and the id tell two projects of the same name apart, so
      // the name is what gets cut.
      text: `${truncateProjectPath(
        name,
        SLACK_OPTION_TEXT_MAX_LENGTH - suffix.length,
      )}${suffix}`,
    },
    value: formatProjectRef(releaseConfig),
  };
}

function getLabelParts({
  description,
  projectId,
  projectPath,
  provider,
}: DataReleaseConfig): [name: string, suffix: string] {
  return [
    projectPath || description || 'project',
    ` · ${provider} ${projectId}`,
  ];
}
