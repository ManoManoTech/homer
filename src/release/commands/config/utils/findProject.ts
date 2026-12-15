import { getProvider } from '@/core/services/providers/ProviderFactory';
import { escapeText } from '@/core/services/slack';
import type { ProviderType } from '@/core/typings/Provider';
import type { UnifiedProject } from '@/core/typings/UnifiedModels';
import { PROVIDER_LABELS } from './providerLabels';

/**
 * Finds a project from what a user typed: its id, or its exact path.
 *
 * @returns the project, or the sentence that says why there is none.
 */
export async function findProject(
  provider: ProviderType,
  query: string,
): Promise<UnifiedProject | string> {
  const notFound = `Homer cannot find \`${escapeText(query)}\` on ${PROVIDER_LABELS[provider]}. Check that Homer's account can see it.`;

  if (/^\d+$/.test(query)) {
    try {
      return await getProvider(provider).fetchProject(Number(query));
    } catch {
      return notFound;
    }
  }
  const projects = await getProvider(provider).searchProjects(query);
  const exactProject = projects.find(
    ({ path }) => path.toLowerCase() === query.toLowerCase(),
  );

  // A project with another path is not what the user asked for, even when it
  // is the only one that the search gives.
  if (exactProject !== undefined) {
    return exactProject;
  }
  return projects.length > 1
    ? 'Several projects match. Use the exact path or the numeric id.'
    : notFound;
}
