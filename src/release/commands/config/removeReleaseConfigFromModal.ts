import {
  getProjectReleases,
  getReleaseConfig,
  removeReleaseConfig,
} from '@/core/services/data';
import { logger } from '@/core/services/logger';
import { slackBotWebClient } from '@/core/services/slack';
import type { BlockActionsPayload } from '@/core/typings/BlockActionPayload';
import type { ButtonAction } from '@/core/typings/ButtonAction';
import { parseProjectRef } from '@/core/utils/projectRef';
import { announceReleaseConfigRemoval } from './utils/announceReleaseConfig';
import { getProjectName } from './utils/providerLabels';
import {
  buildReleaseConfigModalView,
  parseReleaseConfigModalState,
} from './viewBuilders/buildReleaseConfigModalView';

export async function removeReleaseConfigFromModal(
  { user, view }: BlockActionsPayload,
  action: ButtonAction,
): Promise<void> {
  const { channelId } = parseReleaseConfigModalState(view.private_metadata);
  const { projectId, provider } = parseProjectRef(action.value);
  const releaseConfig = await getReleaseConfig(projectId, provider);
  const showNotice = async (notice: string) =>
    slackBotWebClient.views.update({
      view_id: view.id,
      view: await buildReleaseConfigModalView({ channelId }, notice),
    });

  if (releaseConfig === undefined) {
    await showNotice('This release configuration no longer exists.');
    return;
  }
  // The release would lose its deployment webhooks, and could not start.
  const [releaseInProgress] = await getProjectReleases(projectId, provider);

  if (releaseInProgress !== undefined) {
    await showNotice(
      `Release \`${releaseInProgress.tagName}\` is in progress. End or cancel it before removing this configuration.`,
    );
    return;
  }
  await removeReleaseConfig(projectId, provider);
  logger.info(
    { action: 'removed', before: releaseConfig, userId: user.id },
    'Release configuration removed',
  );
  try {
    await showNotice(
      `The release configuration of \`${getProjectName(releaseConfig)}\` is removed.`,
    );
  } finally {
    // The removal is done: its channels are told, even when Slack refuses the
    // update of the modal.
    await announceReleaseConfigRemoval(releaseConfig, user.id);
  }
}
