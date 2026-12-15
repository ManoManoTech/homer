import type { Response } from 'express';
import { HTTP_STATUS_NO_CONTENT } from '@/constants';
import { getReleaseConfig } from '@/core/services/data';
import { isGithubConfigured } from '@/core/services/github';
import { logger } from '@/core/services/logger';
import { escapeText, slackBotWebClient } from '@/core/services/slack';
import type { ProviderType } from '@/core/typings/Provider';
import type {
  SlackExpressRequest,
  SlackSlashCommandResponse,
} from '@/core/typings/SlackSlashCommand';
import { formatProjectRef } from '@/core/utils/projectRef';
import { findProject } from './utils/findProject';
import {
  buildReleaseConfigModalErrorView,
  buildReleaseConfigModalLoadingView,
  buildReleaseConfigModalView,
} from './viewBuilders/buildReleaseConfigModalView';

const USAGE =
  'Usage: `/homer release config` or `/homer release config <gitlab|github> <project id or path>`';

export async function configReleaseRequestHandler(
  req: SlackExpressRequest,
  res: Response,
) {
  const { channel_id, text, trigger_id } =
    req.body as SlackSlashCommandResponse;
  const [provider, query, ...otherWords] = text.trim().split(/\s+/).slice(2);

  if (
    otherWords.length > 0 ||
    (provider !== undefined && !isProvider(provider)) ||
    (provider !== undefined && query === undefined)
  ) {
    res.send(USAGE);
    return;
  }
  if (provider === 'github' && !isGithubConfigured()) {
    res.send(
      'GitHub is not configured on this Homer instance :homer-stressed:',
    );
    return;
  }
  res.sendStatus(HTTP_STATUS_NO_CONTENT);

  // A trigger id lasts about 3 seconds: the modal opens before anything is read.
  const loadingView = await slackBotWebClient.views.open({
    trigger_id,
    view: buildReleaseConfigModalLoadingView(),
  });

  if (!loadingView.view?.id) {
    return;
  }
  const viewId = loadingView.view.id;

  try {
    await slackBotWebClient.views.update({
      view_id: viewId,
      view:
        provider === undefined
          ? await buildReleaseConfigModalView({ channelId: channel_id })
          : await buildViewOfProject(channel_id, provider, query),
    });
  } catch (error) {
    // The command is answered already: without this, the user keeps a modal
    // that loads for ever.
    logger.error(error, 'Cannot build the release configuration modal.');
    await slackBotWebClient.views.update({
      view_id: viewId,
      view: buildReleaseConfigModalErrorView(),
    });
  }
}

function isProvider(word: string): word is ProviderType {
  return word === 'gitlab' || word === 'github';
}

async function buildViewOfProject(
  channelId: string,
  provider: ProviderType,
  query: string,
) {
  const project = await findProject(provider, query);

  if (typeof project === 'string') {
    return buildReleaseConfigModalView({ channelId }, project);
  }
  // A typed project with no configuration does not open the form of a new
  // one: a wrong id must not create a configuration by accident.
  if ((await getReleaseConfig(project.id, provider)) === undefined) {
    return buildReleaseConfigModalView(
      { channelId },
      `No release configuration for \`${provider} ${escapeText(query)}\`.`,
    );
  }
  return buildReleaseConfigModalView({
    channelId,
    projectRef: formatProjectRef({ projectId: project.id, provider }),
  });
}
