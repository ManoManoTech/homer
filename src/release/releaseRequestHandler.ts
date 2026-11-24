import type { Response } from 'express';
import type {
  SlackExpressRequest,
  SlackSlashCommandResponse,
} from '@/core/typings/SlackSlashCommand';
import { endReleaseRequestHandler } from '@/release/commands/end/endReleaseRequestHandler';
import { cancelReleaseRequestHandler } from './commands/cancel/cancelReleaseRequestHandler';
import { configReleaseRequestHandler } from './commands/config/configReleaseRequestHandler';
import { createReleaseRequestHandler } from './commands/create/createReleaseRequestHandler';
import ConfigHelper from './utils/ConfigHelper';

export async function releaseRequestHandler(
  req: SlackExpressRequest,
  res: Response,
) {
  const { channel_id, text } = req.body as SlackSlashCommandResponse;

  const command = text?.split(' ')?.[1];

  // Before the check below: this command is how a channel gets set up.
  if (command === 'config') {
    return configReleaseRequestHandler(req, res);
  }

  if (!(await ConfigHelper.hasChannelReleaseConfigs(channel_id))) {
    res.send(
      'The release command cannot be used in this channel because no project is released from it. Set one up with `/homer release config` :homer-donut:',
    );
    return;
  }

  switch (command) {
    case 'cancel':
      return cancelReleaseRequestHandler(req, res);

    case 'end':
      return endReleaseRequestHandler(req, res);

    default:
      return createReleaseRequestHandler(req, res);
  }
}
