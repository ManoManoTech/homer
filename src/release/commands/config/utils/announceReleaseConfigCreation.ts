import { logger } from '@/core/services/logger';
import { escapeText, slackBotWebClient } from '@/core/services/slack';
import type { DataReleaseConfig } from '@/core/typings/Data';
import { PROVIDER_LABELS } from '../viewBuilders/buildReleaseConfigModalView';

/**
 * Tells every channel of the configuration that it exists: with no
 * authorization, this message is what shows a team that its project was set up.
 */
export async function announceReleaseConfigCreation({
  createdBy,
  notificationChannelIds,
  projectId,
  projectPath,
  provider,
  releaseChannelId,
  releaseManager,
  releaseTagManager,
}: DataReleaseConfig): Promise<void> {
  const project = `\`${escapeText(projectPath ?? String(projectId))}\``;
  const text = [
    `:homer: <@${createdBy}> created the release configuration of project ${project} (${PROVIDER_LABELS[provider]}).`,
    `• Release channel: <#${releaseChannelId}>`,
    `• Notification channels: ${
      notificationChannelIds.map((id) => `<#${id}>`).join(', ') || 'none'
    }`,
    `• Release manager: \`${releaseManager}\``,
    ...(releaseTagManager
      ? [`• Release tag manager: \`${releaseTagManager}\``]
      : []),
  ].join('\n');
  const channelIds = [
    ...new Set([releaseChannelId, ...notificationChannelIds]),
  ];

  const unreachedChannelIds = (
    await Promise.all(
      channelIds.map(async (channel) => {
        try {
          await slackBotWebClient.chat.postMessage({ channel, text });
          return undefined;
        } catch (error) {
          logger.error(
            error,
            `Could not announce a release configuration in ${channel}`,
          );
          return channel;
        }
      }),
    )
  ).filter((channel) => channel !== undefined);

  if (unreachedChannelIds.length === 0) {
    return;
  }
  // The configuration is kept: whether Homer can post is only known by trying.
  try {
    await slackBotWebClient.chat.postMessage({
      channel: createdBy,
      text: `The release configuration of project ${project} is saved, but Homer could not post in ${unreachedChannelIds
        .map((id) => `<#${id}>`)
        .join(
          ', ',
        )}. Check that the id is right and that Homer is a member of the channel.`,
    });
  } catch (error) {
    logger.error(error, 'Could not notify the unreached channels');
  }
}
