import type { Response } from 'express';
import { HTTP_STATUS_NO_CONTENT } from '@/constants';
import { slackBotWebClient } from '@/core/services/slack';
import type {
  SlackExpressRequest,
  SlackSlashCommandResponse,
} from '@/core/typings/SlackSlashCommand';
import {
  buildReleaseConfigModalLoadingView,
  buildReleaseConfigModalView,
} from './viewBuilders/buildReleaseConfigModalView';

export async function configReleaseRequestHandler(
  req: SlackExpressRequest,
  res: Response,
) {
  const { channel_id, text, trigger_id } =
    req.body as SlackSlashCommandResponse;

  if (text.trim().split(/\s+/).length > 2) {
    res.send('Usage: `/homer release config`');
    return;
  }
  res.sendStatus(HTTP_STATUS_NO_CONTENT);

  // A trigger id lasts about 3 seconds: the modal opens before anything is read.
  const loadingView = await slackBotWebClient.views.open({
    trigger_id,
    view: buildReleaseConfigModalLoadingView(),
  });

  if (loadingView.view?.id) {
    await slackBotWebClient.views.update({
      view_id: loadingView.view.id,
      view: await buildReleaseConfigModalView({ channelId: channel_id }),
    });
  }
}
