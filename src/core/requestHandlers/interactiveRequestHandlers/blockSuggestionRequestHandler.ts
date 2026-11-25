import type { PlainTextOption } from '@slack/web-api';
import type { Response } from 'express';
import { logger } from '@/core/services/logger';
import { searchReleaseConfigOptions } from '@/release/commands/config/utils/searchReleaseConfigOptions';

/** What Slack sends when a user types in a select that loads its options. */
interface BlockSuggestionPayload {
  action_id: string;
  type: 'block_suggestion';
  /** The typed text. */
  value: string;
}

export async function blockSuggestionRequestHandler(
  res: Response,
  { action_id, value }: BlockSuggestionPayload,
): Promise<void> {
  let options: PlainTextOption[] = [];

  if (action_id === 'release-config-search-action') {
    options = await searchReleaseConfigOptions(value);
  } else {
    logger.error(new Error(`Unknown block suggestion: ${action_id}`));
  }
  res.json({ options });
}
