import { logger } from '@/core/services/logger';
import { getPermalink, slackBotWebClient } from '@/core/services/slack';
import type { BlockActionsPayloadWithChannel } from '@/core/typings/BlockActionPayload';
import type { StaticSelectAction } from '@/core/typings/StaticSelectAction';
import { parseProjectRef } from '@/core/utils/projectRef';
import { extractActionParameters } from '@/core/utils/slackActions';
import { buildReviewMessage } from '../viewBuilders/buildReviewMessage';

export async function refreshReview(
  payload: BlockActionsPayloadWithChannel,
  action: StaticSelectAction,
) {
  const mergeRequestAction = action.selected_option.value;
  const { channel, user, message } = payload;
  const [projectRef, mergeRequestIidStr] =
    extractActionParameters(mergeRequestAction);

  if (!projectRef || !mergeRequestIidStr) {
    logger.error(
      new Error(
        `Unable to get projectId and mergeRequestIid for action ${mergeRequestAction}.`,
      ),
    );
    return;
  }

  const { projectId, provider } = parseProjectRef(projectRef);
  const mergeRequestIid = parseInt(mergeRequestIidStr, 10);
  const { ts } = message;

  const [reviewMessage, permalink] = await Promise.all([
    buildReviewMessage(channel.id, provider, projectId, mergeRequestIid, ts),
    // The link only decorates the confirmation: it must not block the refresh.
    getPermalink(channel.id, ts).catch((error: unknown) => {
      logger.warn(
        { error, channelId: channel.id, ts },
        'Could not fetch the permalink of a refreshed review message',
      );
      return undefined;
    }),
  ]);

  await slackBotWebClient.chat.update(reviewMessage);

  await slackBotWebClient.chat.postEphemeral({
    channel: channel.id,
    user: user.id,
    text:
      permalink === undefined
        ? 'Review message refreshed :homer-happy:'
        : `Review message refreshed :homer-happy: ${permalink}`,
  });
}
