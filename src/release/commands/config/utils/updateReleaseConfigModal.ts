import type { ModalView } from '@slack/web-api';
import { logger } from '@/core/services/logger';
import { slackBotWebClient } from '@/core/services/slack';
import { buildReleaseConfigModalErrorView } from '../viewBuilders/buildReleaseConfigModalView';

/**
 * Shows the built view, or a sentence when the view cannot be built or when
 * Slack refuses it. Slack is answered already: without the sentence, the user
 * keeps a modal that loads for ever, or that does nothing after a click.
 */
export async function updateReleaseConfigModal(
  viewId: string,
  buildView: () => Promise<ModalView>,
): Promise<void> {
  try {
    await slackBotWebClient.views.update({
      view_id: viewId,
      view: await buildView(),
    });
  } catch (error) {
    logger.error(error, 'Cannot build the release configuration modal.');
    await slackBotWebClient.views.update({
      view_id: viewId,
      view: buildReleaseConfigModalErrorView(),
    });
  }
}
