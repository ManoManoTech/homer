import { slackBotWebClient } from '@/core/services/slack';
import type { BlockActionsPayload } from '@/core/typings/BlockActionPayload';
import type { ProviderType } from '@/core/typings/Provider';
import type { StaticSelectAction } from '@/core/typings/StaticSelectAction';
import {
  buildReleaseConfigModalView,
  parseReleaseConfigModalState,
} from './viewBuilders/buildReleaseConfigModalView';

export async function showNewReleaseConfigForm(
  { view }: BlockActionsPayload,
  provider: ProviderType,
): Promise<void> {
  const { channelId } = parseReleaseConfigModalState(view.private_metadata);

  await slackBotWebClient.views.update({
    view_id: view.id,
    view: await buildReleaseConfigModalView({
      channelId,
      newConfigurationProvider: provider,
    }),
  });
}

export async function showLoadedReleaseConfigForm(
  { view }: BlockActionsPayload,
  action: StaticSelectAction,
): Promise<void> {
  const { channelId } = parseReleaseConfigModalState(view.private_metadata);

  await slackBotWebClient.views.update({
    view_id: view.id,
    view: await buildReleaseConfigModalView({
      channelId,
      projectRef: action.selected_option.value,
    }),
  });
}
