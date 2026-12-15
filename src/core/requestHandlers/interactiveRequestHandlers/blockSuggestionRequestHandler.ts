import type { PlainTextOption } from '@slack/web-api';
import type { Response } from 'express';
import { logger } from '@/core/services/logger';
import { searchReleaseConfigOptions } from '@/release/commands/config/utils/searchReleaseConfigOptions';
import { parseReleaseConfigModalState } from '@/release/commands/config/viewBuilders/buildReleaseConfigModalView';

/** What Slack sends when a user types in a select that loads its options. */
interface BlockSuggestionPayload {
  action_id: string;
  type: 'block_suggestion';
  /** The typed text. */
  value: string;
  /** The view of the select, when it is in a modal. */
  view?: { private_metadata?: string };
}

export async function blockSuggestionRequestHandler(
  res: Response,
  { action_id, value, view }: BlockSuggestionPayload,
): Promise<void> {
  let options: PlainTextOption[] = [];

  if (action_id === 'release-config-search-action') {
    options = await searchReleaseConfigOptions(
      value,
      getReleaseConfigModalChannelId(view?.private_metadata),
    );
  } else {
    logger.error(new Error(`Unknown block suggestion: ${action_id}`));
  }
  res.json({ options });
}

function getReleaseConfigModalChannelId(
  privateMetadata: string | undefined,
): string | undefined {
  try {
    const { channelId } = parseReleaseConfigModalState(privateMetadata);

    return typeof channelId === 'string' ? channelId : undefined;
  } catch {
    // The metadata comes from Slack: without a channel, an empty search has
    // no option.
    return undefined;
  }
}
