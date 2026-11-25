import { logger } from '@/core/services/logger';
import { escapeText, slackBotWebClient } from '@/core/services/slack';
import type { DataReleaseConfig } from '@/core/typings/Data';
import { PROVIDER_LABELS } from './providerLabels';

/**
 * Tells every channel of the configuration that it exists: with no
 * authorization, this message is what shows a team that its project was set up.
 */
export async function announceReleaseConfigCreation(
  releaseConfig: DataReleaseConfig,
): Promise<void> {
  const {
    createdBy,
    notificationChannelIds,
    releaseChannelId,
    releaseManager,
    releaseTagManager,
  } = releaseConfig;

  await announce(
    createdBy,
    releaseConfig,
    [releaseChannelId, ...notificationChannelIds],
    [
      `:homer: <@${createdBy}> created the release configuration of project ${getProjectLabel(releaseConfig)}.`,
      `• Release channel: <#${releaseChannelId}>`,
      `• Notification channels: ${mentionChannels(notificationChannelIds) || 'none'}`,
      `• Release manager: \`${releaseManager}\``,
      ...(releaseTagManager
        ? [`• Release tag manager: \`${releaseTagManager}\``]
        : []),
    ],
  );
}

/**
 * Tells the channels of the configuration what changed, the old ones too: a
 * channel that loses a project must learn it.
 */
export async function announceReleaseConfigChange(
  before: DataReleaseConfig,
  after: DataReleaseConfig,
): Promise<void> {
  const addedChannelIds = after.notificationChannelIds.filter(
    (id) => !before.notificationChannelIds.includes(id),
  );
  const removedChannelIds = before.notificationChannelIds.filter(
    (id) => !after.notificationChannelIds.includes(id),
  );
  const describeChange = (
    label: string,
    format: (config: DataReleaseConfig) => string,
  ) =>
    format(before) === format(after)
      ? []
      : [`• ${label}: ${format(before)} → ${format(after)}`];

  await announce(
    after.updatedBy,
    after,
    [
      before.releaseChannelId,
      ...before.notificationChannelIds,
      after.releaseChannelId,
      ...after.notificationChannelIds,
    ],
    [
      `:homer: <@${after.updatedBy}> changed the release configuration of project ${getProjectLabel(after)}.`,
      ...describeChange(
        'Release channel',
        ({ releaseChannelId }) => `<#${releaseChannelId}>`,
      ),
      ...(addedChannelIds.length > 0
        ? [`• Notification channels added: ${mentionChannels(addedChannelIds)}`]
        : []),
      ...(removedChannelIds.length > 0
        ? [
            `• Notification channels removed: ${mentionChannels(removedChannelIds)} (they no longer receive the deployment messages of this project)`,
          ]
        : []),
      ...describeChange(
        'Release manager',
        ({ releaseManager }) => `\`${releaseManager}\``,
      ),
      ...describeChange('Release tag manager', ({ releaseTagManager }) =>
        releaseTagManager ? `\`${releaseTagManager}\`` : 'none',
      ),
      ...describeChange('Release pipeline', ({ hasReleasePipeline }) =>
        hasReleasePipeline ? 'yes' : 'no',
      ),
      ...describeChange('Description', ({ description }) =>
        description ? escapeText(description) : 'none',
      ),
    ],
  );
}

export async function announceReleaseConfigRemoval(
  releaseConfig: DataReleaseConfig,
  userId: string,
): Promise<void> {
  await announce(
    userId,
    releaseConfig,
    [releaseConfig.releaseChannelId, ...releaseConfig.notificationChannelIds],
    [
      `:homer: <@${userId}> removed the release configuration of project ${getProjectLabel(releaseConfig)}. Homer no longer releases this project, and its channels no longer receive its deployment messages.`,
    ],
    'removed',
  );
}

function getProjectLabel({
  projectId,
  projectPath,
  provider,
}: DataReleaseConfig): string {
  return `\`${escapeText(projectPath ?? String(projectId))}\` (${PROVIDER_LABELS[provider]})`;
}

function mentionChannels(channelIds: string[]): string {
  return channelIds.map((id) => `<#${id}>`).join(', ');
}

async function announce(
  userId: string,
  releaseConfig: DataReleaseConfig,
  channelIds: string[],
  lines: string[],
  outcome = 'saved',
): Promise<void> {
  const text = lines.join('\n');
  const unreachedChannelIds = (
    await Promise.all(
      [...new Set(channelIds)].map(async (channel) => {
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
      channel: userId,
      text: `The release configuration of project \`${escapeText(
        releaseConfig.projectPath ?? String(releaseConfig.projectId),
      )}\` is ${outcome}, but Homer could not post in ${mentionChannels(
        unreachedChannelIds,
      )}. Check that the id is right and that Homer is a member of the channel.`,
    });
  } catch (error) {
    logger.error(error, 'Could not notify the unreached channels');
  }
}
