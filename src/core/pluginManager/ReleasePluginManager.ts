import { readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { logger } from '@/core/services/logger';
import type { ProviderType } from '@/core/typings/Provider';
import { federationReleaseTagManager } from '@/release/commands/create/managers/federationReleaseTagManager';
import { semanticReleaseTagManager } from '@/release/commands/create/managers/semanticReleaseTagManager';
import { stableDateReleaseTagManager } from '@/release/commands/create/managers/stableDateReleaseTagManager';
import type { ReleaseManager } from '@/release/typings/ReleaseManager';
import type { ReleaseTagManager } from '@/release/typings/ReleaseTagManager';

// Relative to this file, so it also finds the plugins copied into the build.
const RELEASE_PLUGIN_DIRECTORY = resolve(__dirname, '../../../plugins/release');
// A name with a dot is not a plugin: declarations, source maps, test files.
const PLUGIN_FILE = /^(?<name>[\w-]+)\.(?:js|ts)$/;

export default class ReleasePluginManager {
  // singleton to load release and release tag managers
  private static instance: ReleasePluginManager = new ReleasePluginManager();
  private readonly releaseManagers: Map<string, ReleaseManager> = new Map();
  private readonly releaseTagManagers: Map<string, ReleaseTagManager> =
    new Map();

  private constructor() {
    // provided release tag managers
    this.releaseTagManagers.set(
      'semanticReleaseTagManager',
      semanticReleaseTagManager,
    );
    this.releaseTagManagers.set(
      'federationReleaseTagManager',
      federationReleaseTagManager,
    );
    this.releaseTagManagers.set(
      'stableDateReleaseTagManager',
      stableDateReleaseTagManager,
    );
  }

  /**
   * Dynamically load a plugin from the given path
   * @param path where the plugin is located
   * @returns default export of the plugin
   */
  static async loadReleaseManagerPlugin(path: string) {
    const errMessage =
      'Cannot load release manager plugin. Invalid path or plugin already loaded.';
    const releaseManagerName = path.split('/').pop()!;
    if (this.instance.releaseManagers.has(releaseManagerName)) {
      throw new Error(`${errMessage} Plugin: ${releaseManagerName}`);
    }
    try {
      // import default export from the given path
      const { default: releaseManager } = await import(path);
      // add the release manager to the map
      this.instance.releaseManagers.set(releaseManagerName, releaseManager);
      return releaseManager;
    } catch (error) {
      throw new Error(`${errMessage} Reason: ${error}`);
    }
  }

  /**
   * Names of the files in `pluginDirectory` whose default export is a release
   * manager. A file that cannot be loaded is left out, so that one broken
   * plugin does not hide the others.
   */
  static async listInstalledReleaseManagers(
    pluginDirectory = RELEASE_PLUGIN_DIRECTORY,
  ): Promise<string[]> {
    return (await readReleaseManagers(pluginDirectory)).map(({ name }) => name);
  }

  /**
   * Names of the installed release managers that declare `provider`. A
   * release manager that declares no provider is in no list.
   */
  static async listReleaseManagersOf(
    provider: ProviderType,
    pluginDirectory = RELEASE_PLUGIN_DIRECTORY,
  ): Promise<string[]> {
    return (await readReleaseManagers(pluginDirectory))
      .filter(({ releaseManager }) =>
        releaseManager.providers?.includes(provider),
      )
      .map(({ name }) => name);
  }

  /**
   * Loads every installed release manager. Homer does it at its start: a
   * release manager can call another one through `getReleaseManager`, which
   * only gives the ones that are loaded.
   */
  static async loadInstalledReleaseManagers(): Promise<void> {
    const installed = await readReleaseManagers(RELEASE_PLUGIN_DIRECTORY);

    for (const { name, releaseManager } of installed) {
      if (!this.instance.releaseManagers.has(name)) {
        this.instance.releaseManagers.set(name, releaseManager);
      }
    }
  }

  /**
   * The release manager of that name. Only the files of the plugin directory
   * are loaded, so a name never reaches an import path.
   */
  static async findReleaseManager(
    name: string,
  ): Promise<ReleaseManager | undefined> {
    if (!this.instance.releaseManagers.has(name)) {
      await this.loadInstalledReleaseManagers();
    }
    return this.instance.releaseManagers.get(name);
  }

  static getReleaseManager(name: string) {
    return this.instance.releaseManagers.get(name);
  }

  static getReleaseTagManager(name: string) {
    return this.instance.releaseTagManagers.get(name);
  }

  static listReleaseTagManagers(): string[] {
    return [...this.instance.releaseTagManagers.keys()].sort();
  }
}

/** The release managers of `pluginDirectory`, sorted by name. */
async function readReleaseManagers(
  pluginDirectory: string,
): Promise<{ name: string; releaseManager: ReleaseManager }[]> {
  const entries = await readdir(pluginDirectory, { withFileTypes: true });
  // A plugin can be there twice, as a source file and as a compiled file.
  const names = [
    ...new Set(
      entries
        .filter((entry) => !entry.isDirectory())
        .map((entry) => PLUGIN_FILE.exec(entry.name)?.groups?.name)
        .filter((name): name is string => name !== undefined),
    ),
  ].sort();

  const plugins = await Promise.all(
    names.map(async (name) => {
      let plugin: Partial<ReleaseManager> | undefined;

      try {
        ({ default: plugin } = await import(`${pluginDirectory}/${name}`));
      } catch (error) {
        logger.error(error, `Cannot load release manager plugin "${name}".`);
        return undefined;
      }
      return typeof plugin?.getReleaseStateUpdate === 'function' &&
        typeof plugin?.isReadyToRelease === 'function'
        ? { name, releaseManager: plugin as ReleaseManager }
        : undefined;
    }),
  );
  return plugins.filter((plugin) => plugin !== undefined);
}
