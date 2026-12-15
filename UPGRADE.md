# Upgrade to 4.x.x

## Breaking change: the release configuration moves to the database

Homer no longer reads `config/homer/projects.json` to know which projects it
releases. It reads the `ReleaseConfigs` table.

**What happens at the first start of this version**

- Two migrations create the `ReleaseConfigs` and `ReleaseConfigImports` tables.
- Homer copies the entries of `config/homer/projects.json` into
  `ReleaseConfigs`. An entry without `provider` is copied as a GitLab project.
  A project that already has a release configuration keeps it.
- Homer records the import in `ReleaseConfigImports`, so that it runs one time
  only.
- Homer logs `Imported <n> release configuration(s) from projects.json. The
file is not read again.`

**Action required: none for the upgrade itself.** Deploy this version with the
same `projects.json` as before.

**After the first start, a change to `projects.json` has no effect.** Homer
does not read the file again, even when users remove every release
configuration. To import the file again, delete the rows of the
`ReleaseConfigImports` table and restart Homer: it copies the entries of the
projects that have no release configuration.

A file with no project is not an import: Homer records nothing, and imports
the file at a later start if it then has projects.

**What to check in the logs of the first start**

- `The release configuration file is not valid: nothing is imported.` The file
  fails the schema. Homer starts, and the release commands answer that the
  channel is not set up. Fix the file and restart.
- `... is in the file more than once. Only its first entry is imported.`
- `... has a release manager that is not installed: "<name>".` The entry is
  copied, but the project cannot be released, and its deployment webhooks are
  ignored, until the plugin is in `plugins/release`. The other projects are not
  affected. Before this version, one unknown release manager stopped the
  releases of every project.
- An error from the database during the import stops the start. Nothing is
  copied, so the next start tries again.

**The bundled `projects.json` is now empty.** The example project it contained
is no longer imported by an installation that did not replace the file.

**Rolling back.** The previous version reads the file again. Keep the file
until you are sure that you stay on this version.

**Later.** The import, the file and the `ReleaseConfigImports` table are
temporary. The next major version removes them, when the installations have
moved to the release configuration in Slack.

## New: the release configuration is changed from Slack

`/homer release config` opens a modal that creates, changes and removes the
release configuration of a project. See
[Configure releases](README.md#7-configure-releases).

- No change is needed in the Slack app: it is one more word after
  `/homer release`.
- **Any Slack user can use it.** Before this version, a change needed a change
  of the file and a new deployment. Homer posts each change in the channels of
  the project, and writes a log line with the old and the new values.

## Action required for custom release managers: declare the providers

The modal offers a release manager only for the providers that it declares.
Add `providers` to each of your release managers:

```js
exports.default = {
  getReleaseStateUpdate,
  isReadyToRelease,
  providers: ['gitlab'],
};
```

A release manager that declares none still loads. The projects that use it are
released as before, and the modal can still save their configuration. But the
modal does not offer it for a new configuration, or for a project that does
not use it yet. See [PLUGIN_RELEASE.md](docs/PLUGIN_RELEASE.md).

## Action required for custom release managers: one file with a simple name

Homer now loads a release manager only when it is one file directly in
`plugins/release`, and its name has only letters, digits, `_` and `-`:
`myReleaseManager.js`.

Before this version, Homer imported any name that `projects.json` gave. Two
layouts that worked before do not work now:

- a directory, such as `plugins/release/myReleaseManager/index.js`;
- a file with another dot in its name, such as `my.releaseManager.js`.

A project that uses such a release manager is imported, but Homer reports that
its release manager is not installed. The project cannot be released, and its
deployment webhooks are ignored. Move the plugin to one file with a simple
name, and change the release manager of the project with
`/homer release config`.

The reason is safety: a Slack user now chooses the release manager, so Homer
accepts a name only from the list of the files that it finds.

## Optional: the search of release configurations

The modal can have a search field, for installations with many projects. It is
off by default. To turn it on, set the `Options Load URL` of the Slack app,
then set `RELEASE_CONFIG_SEARCH=true`. See
[Configure releases](README.md#7-configure-releases).

# Upgrade to 2.x.x

## Database

This version adds a new field to the `Releases` table.

By default, the column will be added automatically by the application. However, if the application's database user lacks the necessary permissions, you will need to execute this SQL script manually:

```postgresql
ALTER TABLE "Releases"  ADD COLUMN ts varchar(255) NULL;
```

## Breaking Change: `DataRelease` Field Structure Update

This is an important notice for all Release Managers.

The data structure for the `successfulDeployments`, `failedDeployments`, and `startedDeployments` fields within the `DataRelease` object has been changed.

**Action Required:** If your code accesses these fields, you must update it to support the new structure.

### Change Details

- **Previous Type**: `string[]`
- **New Type**: `ReleaseDeploymentInfo[]`

The `ReleaseDeploymentInfo` type is an object with the following structure:

```typescript
interface ReleaseDeploymentInfo {
  environment: string;
  date?: string;
}
```

For example, code that previously accessed an environment name directly from the array (e.g., `deployments[0]`) must now access the `environment` property of the object (e.g., `deployments[0].environment`).

# Upgrade to 1.x.x

## BC BREAK: removed default monitoring state exposure

Information exposed under `/api/monitoring/state` are not anymore available. It was unnecessary, [leaking possible private information](https://github.com/ManoManoTech/homer/issues/89) and requiring some dependencies.

## BC BREAK: update to Node v24

Docker Image and projects are now using `node` v24. Please update your related pipelines/actions/based images.
