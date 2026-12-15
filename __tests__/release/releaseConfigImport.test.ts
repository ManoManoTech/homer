import {
  createReleaseConfig,
  getReleaseConfigs,
  removeReleaseConfig,
} from '@/core/services/data';
import { importReleaseConfigs } from '@/release/utils/importReleaseConfigs';

const websiteEntry = {
  description: 'website',
  notificationChannelIds: ['C2', 'C3'],
  projectId: 1,
  provider: 'gitlab',
  releaseChannelId: 'C1',
  releaseManager: 'defaultReleaseManager',
  releaseTagManager: 'semanticReleaseTagManager',
};

describe('import of the release configuration file', () => {
  it('copies each entry of the file into an empty table', async () => {
    const imported = await importReleaseConfigs({
      projects: [
        websiteEntry,
        {
          hasReleasePipeline: false,
          notificationChannelIds: [],
          projectId: 2,
          provider: 'github',
          releaseChannelId: 'C4',
          releaseManager: 'githubReleaseManager',
        },
      ],
    });

    expect(imported).toEqual(2);
    expect(await getReleaseConfigs()).toEqual([
      {
        createdBy: 'projects.json',
        description: 'website',
        hasReleasePipeline: true,
        notificationChannelIds: ['C2', 'C3'],
        projectId: 1,
        provider: 'gitlab',
        releaseChannelId: 'C1',
        releaseManager: 'defaultReleaseManager',
        releaseTagManager: 'semanticReleaseTagManager',
        updatedBy: 'projects.json',
      },
      {
        createdBy: 'projects.json',
        hasReleasePipeline: false,
        notificationChannelIds: [],
        projectId: 2,
        provider: 'github',
        releaseChannelId: 'C4',
        releaseManager: 'githubReleaseManager',
        updatedBy: 'projects.json',
      },
    ]);
  });

  it('copies only the entries of the projects that have no release configuration yet', async () => {
    await createReleaseConfig({
      createdBy: 'U1',
      hasReleasePipeline: true,
      notificationChannelIds: [],
      projectId: 9,
      provider: 'gitlab',
      releaseChannelId: 'C9',
      releaseManager: 'defaultReleaseManager',
      updatedBy: 'U1',
    });

    const imported = await importReleaseConfigs({
      projects: [websiteEntry, { ...websiteEntry, projectId: 9 }],
    });

    expect(imported).toEqual(1);
    expect(
      (await getReleaseConfigs()).map(({ projectId, releaseChannelId }) => [
        projectId,
        releaseChannelId,
      ]),
    ).toEqual([
      [9, 'C9'],
      [1, 'C1'],
    ]);
  });

  it('does not bring back a configuration that was removed after the import', async () => {
    await importReleaseConfigs({ projects: [websiteEntry] });
    await removeReleaseConfig(1, 'gitlab');

    const imported = await importReleaseConfigs({ projects: [websiteEntry] });

    expect(imported).toEqual(0);
    expect(await getReleaseConfigs()).toEqual([]);
  });

  it('imports at the next call when the first file failed the schema', async () => {
    await importReleaseConfigs({ projects: [{ projectId: 2 }] });

    const imported = await importReleaseConfigs({ projects: [websiteEntry] });

    expect(imported).toEqual(1);
  });

  it('imports at the next call when the first file had no project', async () => {
    await importReleaseConfigs({ projects: [] });

    const imported = await importReleaseConfigs({ projects: [websiteEntry] });

    expect(imported).toEqual(1);
  });

  it('copies nothing from a file that fails the schema', async () => {
    const imported = await importReleaseConfigs({
      projects: [websiteEntry, { projectId: 2 }],
    });

    expect(imported).toEqual(0);
    expect(await getReleaseConfigs()).toEqual([]);
  });

  it('keeps the first of two entries for one project', async () => {
    await importReleaseConfigs({
      projects: [websiteEntry, { ...websiteEntry, releaseChannelId: 'C8' }],
    });

    expect(
      (await getReleaseConfigs()).map(
        ({ releaseChannelId }) => releaseChannelId,
      ),
    ).toEqual(['C1']);
  });

  it('copies an entry without a provider as a GitLab project', async () => {
    const { provider: _provider, ...entryWithoutProvider } = websiteEntry;

    await importReleaseConfigs({ projects: [entryWithoutProvider] });

    expect((await getReleaseConfigs()).map(({ provider }) => provider)).toEqual(
      ['gitlab'],
    );
  });

  it('keeps an entry with a provider and one without for the same GitLab project as one', async () => {
    const { provider: _provider, ...entryWithoutProvider } = websiteEntry;

    await importReleaseConfigs({
      projects: [entryWithoutProvider, { ...websiteEntry, description: 'b' }],
    });

    expect(
      (await getReleaseConfigs()).map(({ description }) => description),
    ).toEqual(['website']);
  });

  it('copies the same project id on both providers', async () => {
    await importReleaseConfigs({
      projects: [
        websiteEntry,
        {
          ...websiteEntry,
          provider: 'github',
          releaseManager: 'githubReleaseManager',
        },
      ],
    });

    expect((await getReleaseConfigs()).map(({ provider }) => provider)).toEqual(
      ['gitlab', 'github'],
    );
  });

  it('copies an entry whose release manager is not installed', async () => {
    await importReleaseConfigs({
      projects: [{ ...websiteEntry, releaseManager: 'missingReleaseManager' }],
    });

    expect(
      (await getReleaseConfigs()).map(({ releaseManager }) => releaseManager),
    ).toEqual(['missingReleaseManager']);
  });

  it('copies an entry whose release tag manager is not a built-in', async () => {
    await importReleaseConfigs({
      projects: [{ ...websiteEntry, releaseTagManager: 'missingTagManager' }],
    });

    expect(
      (await getReleaseConfigs()).map(
        ({ releaseTagManager }) => releaseTagManager,
      ),
    ).toEqual(['missingTagManager']);
  });
});
