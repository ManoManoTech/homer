import path from 'node:path';
import ReleasePluginManager from '@/core/pluginManager/ReleasePluginManager';
import { semanticReleaseTagManager } from '@/release/commands/create/managers/semanticReleaseTagManager';
import defaultReleaseManager from '@root/plugins/release/defaultReleaseManager';
import libraryReleaseManager from '@root/plugins/release/libraryReleaseManager';

const TEST_PLUGIN_DIRECTORY = path.resolve(
  __dirname,
  '../../__fixtures__/plugins/release',
);

describe('pluginManager', () => {
  beforeAll(async () => {
    // Due to singleton pattern, the release manager may already be loaded during test launch
    if (!ReleasePluginManager.getReleaseManager('defaultReleaseManager')) {
      await ReleasePluginManager.loadReleaseManagerPlugin(
        '@root/plugins/release/defaultReleaseManager',
      );
    }
  });
  it('should throw an error if the plugin is not found', async () => {
    await expect(async () =>
      ReleasePluginManager.loadReleaseManagerPlugin('invalidPath'),
    ).rejects.toThrow(
      "Cannot load release manager plugin. Invalid path or plugin already loaded. Reason: Error: Cannot find module 'invalidPath' from 'src/core/pluginManager/ReleasePluginManager.ts'",
    );
  });
  it('should throw an error if the plugin is already added', async () => {
    await expect(async () =>
      ReleasePluginManager.loadReleaseManagerPlugin(
        '@root/plugins/release/defaultReleaseManager',
      ),
    ).rejects.toThrow(
      'Cannot load release manager plugin. Invalid path or plugin already loaded. Plugin: defaultReleaseManager',
    );
  });
  it('should return release manager by name', async () => {
    expect(
      ReleasePluginManager.getReleaseManager('defaultReleaseManager'),
    ).toEqual(defaultReleaseManager);
  });
  it('should return a provided release manager', async () => {
    expect(
      ReleasePluginManager.getReleaseManager('defaultReleaseManager'),
    ).toEqual(defaultReleaseManager);
  });
  it('gives an installed release manager that no release configuration has used yet', () => {
    expect(
      ReleasePluginManager.getReleaseManager('libraryReleaseManager'),
    ).toBe(libraryReleaseManager);
  });
  it('lists the names of the release tag managers', () => {
    expect(ReleasePluginManager.listReleaseTagManagers()).toEqual([
      'federationReleaseTagManager',
      'semanticReleaseTagManager',
      'stableDateReleaseTagManager',
    ]);
  });
  it('should return release tag manager by name', async () => {
    expect(
      ReleasePluginManager.getReleaseTagManager('semanticReleaseTagManager'),
    ).toEqual(semanticReleaseTagManager);
  });
  describe('installed release managers', () => {
    it('lists the release managers of the plugin directory by name', async () => {
      expect(
        await ReleasePluginManager.listInstalledReleaseManagers(
          TEST_PLUGIN_DIRECTORY,
        ),
      ).toEqual(['anotherValidManager', 'validManager']);
    });
    it('leaves out a file whose default export is not a release manager', async () => {
      expect(
        await ReleasePluginManager.listInstalledReleaseManagers(
          TEST_PLUGIN_DIRECTORY,
        ),
      ).not.toContain('notAManager');
    });
    it('leaves out a file that fails to load', async () => {
      expect(
        await ReleasePluginManager.listInstalledReleaseManagers(
          TEST_PLUGIN_DIRECTORY,
        ),
      ).not.toContain('brokenManager');
    });
    it('leaves out type declarations and source maps', async () => {
      const names = await ReleasePluginManager.listInstalledReleaseManagers(
        TEST_PLUGIN_DIRECTORY,
      );

      expect(names).not.toContain('typesOnly');
      expect(names).not.toContain('typesOnly.d');
      expect(names).not.toContain('validManager.js');
    });
    it('lists a manager once when it has a source file and a compiled file', async () => {
      const names = await ReleasePluginManager.listInstalledReleaseManagers(
        TEST_PLUGIN_DIRECTORY,
      );

      expect(names.filter((name) => name === 'anotherValidManager')).toEqual([
        'anotherValidManager',
      ]);
    });
    it('leaves out a release manager whose file name has a dot in it', async () => {
      const names = await ReleasePluginManager.listInstalledReleaseManagers(
        TEST_PLUGIN_DIRECTORY,
      );

      expect(names).not.toContain('dotted.name');
      expect(names).not.toContain('.hiddenManager');
    });
    it('lists only the release managers that declare the given provider', async () => {
      expect(
        await ReleasePluginManager.listReleaseManagersOf(
          'gitlab',
          TEST_PLUGIN_DIRECTORY,
        ),
      ).toEqual(['validManager']);
    });
    it('lists no release manager for a provider that none declares', async () => {
      expect(
        await ReleasePluginManager.listReleaseManagersOf(
          'github',
          TEST_PLUGIN_DIRECTORY,
        ),
      ).toEqual([]);
    });
    it('lists the built-in release managers by default', async () => {
      expect(await ReleasePluginManager.listInstalledReleaseManagers()).toEqual(
        [
          'defaultReleaseManager',
          'githubReleaseManager',
          'libraryReleaseManager',
        ],
      );
    });
  });
});
