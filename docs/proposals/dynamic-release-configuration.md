# Proposal: dynamic release configuration

Status: design agreed with the maintainer on 2026-11-19. Implemented on
2026-11-25, with the differences listed in section 7. The other sections are
the design as it was agreed, and are not rewritten.

**Goal.** Let teams add and change the release configuration of their project
without a maintainer editing `config/homer/projects.json` and redeploying Homer.

**Summary.**

- Release configurations move to a database table with the same fields as the
  file.
- `projects.json` is imported once, at the first start of the new version.
  After that the database is the source of truth and the file is not read.
- Any Slack user changes a configuration from any channel, through one modal
  opened by `/homer release config`. There is no authorization for now.
- A new configuration starts with a "New configuration" button. An existing
  one is loaded with `/homer release config <gitlab|github> <project>`, from
  the list of the current channel, or with an optional search.
- Every change is announced in every channel it affects.
- It ships as one major version, `v4.0.0`.

**How to read the references.** Line references are against commit `b525943`.
`upstream/main` is one commit ahead (`f3c4eae`); that commit only changes
`handleNoteEvent.ts` and its test, so the release code is the same.

**What was checked.** Statements about the code come from reading it. Nothing
was executed: no test, no migration, no Slack call. Slack limits were checked
against Slack's documentation where the text says so. Statements marked
**not verified** could not be confirmed.

---

## 1. Current state

### 1.1 What an entry holds

| Field                    | Type                                         | Required | Source                                                                                                                          |
| ------------------------ | -------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `projectId`              | number                                       | yes      | `src/release/utils/configBuilder.ts:20`                                                                                         |
| `provider`               | `gitlab` \| `github`, default `gitlab`       | no       | `configBuilder.ts:21-25`, `src/release/typings/ProjectReleaseConfig.ts:8-9`                                                     |
| `releaseChannelId`       | string                                       | yes      | `configBuilder.ts:26`                                                                                                           |
| `notificationChannelIds` | string[]                                     | yes      | `configBuilder.ts:19`                                                                                                           |
| `releaseManager`         | string (plugin name)                         | yes      | `configBuilder.ts:27`                                                                                                           |
| `releaseTagManager`      | string                                       | no       | `configBuilder.ts:28`                                                                                                           |
| `hasReleasePipeline`     | boolean, default `true`                      | no       | `configBuilder.ts:30`, `src/release/commands/create/utils/startRelease.ts:25`                                                   |
| `description`            | string, a label for people who read the file | no       | `configBuilder.ts:29`. It is carried into the built object (`configBuilder.ts:70`, `:77`) but no reader in section 1.4 uses it. |

The Ajv schema rejects unknown fields (`configBuilder.ts:38`, `:50`).

### 1.2 How it is loaded

- `ConfigHelper` imports the JSON file statically
  (`src/release/utils/ConfigHelper.ts:9`). `resolveJsonModule` is on
  (`tsconfig.json:15`) and the build includes `config/homer`
  (`tsconfig.build.json:3`), so the file ends up in `dist/config/homer/`.
  Installations replace it there (`examples/deploy/Dockerfile:5`).
- **The file is not read at startup.** `start()` loads the user identity
  resolvers, connects to the database and resumes pending releases
  (`src/start.ts:13-44`). It never touches `ConfigHelper`.
- The configuration is built on first use and kept in a static field for the
  life of the process (`ConfigHelper.ts:18-27`). There is no reload.
- Building does two things (`configBuilder.ts:55-85`): validate the whole file
  with Ajv, then resolve names to objects.
  - A release manager name is imported from
    `@root/plugins/release/<name>` on first sight (`configBuilder.ts:71-75`,
    `src/core/pluginManager/ReleasePluginManager.ts:35-51`). The name is put in
    the import path as is. Nothing checks it for `/` or `..`.
  - A release tag manager name is looked up in a fixed record of three
    built-ins (`ConfigHelper.ts:11-15`). These are not plugins. The same three
    are registered a second time in `ReleasePluginManager.ts:16-27`.

### 1.3 Failure behaviour

| Case                           | What happens                                                                                                                                                                                                                   | Reference                                                                                             |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| File fails the schema          | `buildProjectReleaseConfigs` throws. `projectReleaseConfigs` stays `undefined`, so the build is tried again, and fails again, on every call. Homer starts normally. Every `/homer release` and every deployment webhook fails. | `configBuilder.ts:59-67`, `ConfigHelper.ts:20-27`                                                     |
| Unknown release manager        | Same as above: one bad entry breaks every project.                                                                                                                                                                             | `ReleasePluginManager.ts:42-50`                                                                       |
| Unknown release tag manager    | Silently `undefined`. The error shows only when someone opens the release modal for that project.                                                                                                                              | `configBuilder.ts:79-81`, `src/release/commands/create/viewBuilders/buildReleaseModalView.ts:117-121` |
| Plugin exports the wrong shape | Not checked. Fails at first call. Identity plugins do check their shape.                                                                                                                                                       | `ReleasePluginManager.ts:44-46` versus `src/core/services/userIdentity.ts:92-104`                     |

A failing deployment webhook is passed to `catchAsyncRouteErrors`
(`src/router.ts:24`). GitLab disables webhooks that keep failing
(stated in `userIdentity.ts:11-13`).

### 1.4 Every reader of the configuration

All readers go through `ConfigHelper`. All its methods are already `async`
(`ConfigHelper.ts:29-66`). That matters: the source can change without touching
a call site.

| Reader                                                                    | Call                              | Purpose                                                           |
| ------------------------------------------------------------------------- | --------------------------------- | ----------------------------------------------------------------- |
| `src/release/releaseRequestHandler.ts:18`                                 | `hasChannelReleaseConfigs`        | Gate: `/homer release …` is refused in a channel without a config |
| `src/release/commands/create/viewBuilders/buildReleaseModalView.ts:70`    | `getChannelProjectReleaseConfigs` | Project list of the release modal                                 |
| `buildReleaseModalView.ts:104`                                            | `getProjectReleaseConfig`         | Managers used to build the modal                                  |
| `src/release/releaseBlockActionsHandler.ts:52`                            | `getProjectReleaseConfig`         | Forwards unknown `release*` actions to the manager                |
| `src/release/commands/create/utils/createRelease.ts:34`                   | `getProjectReleaseConfig`         | Manager used to filter the changelog and clean old releases       |
| `src/release/commands/create/utils/waitForReadinessAndStartRelease.ts:37` | `getProjectReleaseConfig`         | Manager readiness check, release channel, `hasReleasePipeline`    |
| `src/release/commands/create/utils/startRelease.ts:28`                    | `getProjectReleaseConfig`         | Release channel of the release message                            |
| `src/release/commands/create/hookHandlers/deploymentHookHandler.ts:29`    | `hasProjectReleaseConfig`         | Gate for GitLab deployment webhooks                               |
| `src/core/requestHandlers/githubHookHandler.ts:354`                       | `hasProjectReleaseConfig`         | Gate for GitHub `deployment_status` webhooks                      |
| `src/release/commands/create/hookHandlers/handleDeploymentEvent.ts:106`   | `getProjectReleaseConfig`         | Notification channels, release channel, manager state machine     |
| `src/release/commands/cancel/cancelReleaseRequestHandler.ts:23`           | `getChannelProjectReleaseConfigs` | Releases that can be canceled from the channel                    |
| `src/release/commands/cancel/cancelRelease.ts:32`                         | `getProjectReleaseConfig`         | Channels to notify and update                                     |
| `src/release/commands/end/endReleaseRequestHandler.ts:22`                 | `getChannelProjectReleaseConfigs` | Releases that can be ended from the channel                       |
| `src/release/commands/end/endRelease.ts:30`                               | `getProjectReleaseConfig`         | Channels to notify, manager                                       |

Tests read it too. Most release tests take the bundled example file as their
fixture (project `1148`, channel `C0XXXXXXXXX`, for example
`__tests__/release/createRelease.test.ts:31-35`). Two tests replace the file
with `jest.mock` (`__tests__/release/createReleaseProjectSelection.test.ts:25`,
`__tests__/release/createReleaseConcurrentModalUpdates.test.ts:25`). Two mock
`ConfigHelper` itself (`__tests__/release/deploymentHook.test.ts:30-36`,
`__tests__/github/deployment.test.ts:63-71`).

### 1.5 What having a configuration enables

A configuration is not inert. With one, Homer will:

- accept `/homer release`, `cancel` and `end` in `releaseChannelId`
  (`releaseRequestHandler.ts:18-36`);
- create a tag and a release on the provider with Homer's token
  (`startRelease.ts:33-38`);
- cancel pipelines and rename releases on cancel (`cancelRelease.ts:44-57`);
- act on deployment webhooks and post in every `notificationChannelIds`
  channel (`handleDeploymentEvent.ts:118-133`, `cancelRelease.ts:61-79`,
  `endRelease.ts:44-59`).

So "who may write a configuration" decides who can make Homer tag a project,
and which channels receive messages.

### 1.6 How a release refers to its configuration

A `Releases` row stores `projectId`, `provider`, `tagName`, `state`, `ts` and
the deployments (`src/core/services/data.ts:75-86`). It stores no channel and
no manager name. Each step reads the configuration again (table in 1.4). The
readiness loop is the one exception: it keeps the manager object it read at the
start for up to 45 minutes
(`waitForReadinessAndStartRelease.ts:17`, `:36-37`, `:101-145`).

### 1.7 Existing building blocks the design reuses

| Need                                        | Existing pattern                                    | Reference                                                                                   |
| ------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Sub-command routing                         | `text.split(' ')[1]`                                | `releaseRequestHandler.ts:25-36`, `src/project/projectRequestHandler.ts:13-27`              |
| Modal within the 3 s `trigger_id` window    | open a loading view, then `views.update`            | `src/release/commands/create/createReleaseRequestHandler.ts:19-29`                          |
| View submission routing                     | `callback_id.startsWith('release')`                 | `src/core/requestHandlers/interactiveRequestHandlers/viewSubmissionRequestHandler.ts:18-20` |
| Block action routing                        | `action_id.startsWith('release')`                   | `src/core/requestHandlers/interactiveRequestHandlers/blockActionsRequestHandler.ts:32-33`   |
| Field errors in a modal                     | `response_action: 'errors'` keyed by `block_id`     | `src/release/releaseViewSubmissionHandler.ts:33-38`                                         |
| Provider call before answering a submission | `hasTag` before the 204                             | `releaseViewSubmissionHandler.ts:31`, `:92-116`                                             |
| Confirm dialog on a destructive button      | `confirm`                                           | `src/release/commands/create/viewBuilders/buildReleaseMessage.ts:430-445`                   |
| Project lookup by id, name or URL           | `fetchProject`, `searchProjects`                    | `src/project/commands/add/addProjectRequestHandler.ts:45-78`                                |
| Project reference in an action value        | `formatProjectRef` / `parseProjectRef`              | `src/core/utils/projectRef.ts:16-32`                                                        |
| Slack user to git username                  | `findGitUsername(provider, slackUserId)`            | `src/core/services/slackUsers.ts:81-86`                                                     |
| Cross-instance lock                         | `withAdvisoryLock`                                  | `data.ts:374-385`                                                                           |
| Plugin directory parameter for tests        | `loadUserIdentityResolvers(names, pluginDirectory)` | `userIdentity.ts:60-64`                                                                     |

### 1.8 Database facts

- Sequelize models `Project`, `Release`, `Review` (`data.ts:68-95`).
- Production runs Umzug migrations, development runs `sync({ alter: true })`
  (`data.ts:127-132`). Model and migration must change together.
- `projectId` is already `BIGINT` on the three tables
  (`src/core/migrations/2026.11.10T00.00.01.add-repo-provider.ts:44-48`,
  `data.ts:46-52`).
- The provider column is named `repoProvider`. The model attribute is
  `provider` (`data.ts:58-63`). On existing tables it is nullable with a
  default, for rows that predate GitHub.
- Migrations are raw SQL in one transaction, idempotent, with a `down`
  (`src/core/migrations/2026.04.02T00.00.00.initial-schema.ts:7-59`).
- JSON is already stored in `TEXT` columns (`data.ts:77-83`, `:224-227`).

### 1.9 Authorization facts

- Homer has no authorization today. Security review findings C1, C2 and P1
  apply to releases too: no release handler checks who clicks
  (`src/release/commands/cancel/cancelReleaseButtonHandler.ts:11-16`,
  `src/release/commands/end/endReleaseButtonHandler.ts:6-10`).
- The Slack user id in a command or an interaction comes from a Slack-signed
  request (`src/router.ts:15-29`). It is the one identity Homer can trust.
- Identity mapping exists in both directions.
  - Git user to Slack user: `findChatUser` (`userIdentity.ts:124-162`).
  - Slack user to git username: `findGitUsernameOfChatUser`
    (`userIdentity.ts:171-205`). It is optional for a resolver
    (`src/core/typings/UserIdentity.ts:48`). A resolver without it stops the
    search (`userIdentity.ts:175-177`).
  - For GitLab the built-in resolver answers with the local part of the Slack
    email when its domain is in `EMAIL_DOMAINS` (`userIdentity.ts:33-39`). That
    is a naming convention, not a proof.
  - For GitHub only `config/homer/githubUsers.json` maps a Slack email to a
    login (`slackUsers.ts:56-65`,
    `src/core/services/githubUsers.ts:31-35`). That file is bundled too
    (`githubUsers.ts:2`).
- Homer calls no member or permission endpoint today. `gitlab.ts` and
  `github.ts` contain no such call (exports listed at
  `src/core/services/gitlab.ts:30-445`, `src/core/services/github.ts:27-437`).
  `GitlabProjectDetails.permissions` is typed
  (`src/core/typings/GitlabProject.ts:84-93`) but it describes the token's own
  access, not a Slack user's.

### 1.10 Multi-instance facts

Homer is not safe with several instances today, for releases.

- Each instance resumes every `notYetReady` release at start
  (`src/start.ts:36`,
  `src/release/commands/create/utils/waitForNonReadyReleases.ts:4-11`). Two
  instances would both poll and both call `startRelease`.
- `runExclusive` is in-process and says so
  (`src/core/utils/runExclusive.ts:6-7`).
- Reviews were made cross-instance with `withAdvisoryLock`
  (`src/review/commands/share/events/handlePullRequestEvent.ts:86-87`). Note
  debouncing is still in memory
  (`src/review/commands/share/events/handleNoteEvent.ts:18`).
- The GitHub repository name cache is in memory
  (`src/core/services/github.ts:33`).
- The configuration cache is in memory (`ConfigHelper.ts:18`). That is harmless
  today because every instance has the same file.

The design must not make this worse. It must not add in-memory state that
needs invalidation.

---

## 2. Options

### (a) Database only, edited from Slack

The file is removed. All configurations live in a table. Users edit them with
commands and a modal.

### (b) File or URL reloaded at runtime

Homer reads `projects.json` from disk, or fetches it from a URL, and reads it
again when it changes (file watch, or a timer). The content stays in Git, in
the deployment repository.

### (c) Hybrid: file and database

Both sources are read. Two variants:

- **(c1) The file seeds the database.** At start, entries missing from the
  table are inserted. After that the database is the truth.
- **(c2) The file wins.** File entries are read-only and take precedence.
  Projects that are not in the file can be configured from Slack.

### Comparison

|                                    | (a) Database only                                                                                                                                     | (b) Reloaded file / URL                                                                                                          | (c1) File seeds DB                                                                                                                     | (c2) File wins, DB adds                                                                                |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| User experience                    | Self-service in Slack. Immediate.                                                                                                                     | Open a merge request on another repository, wait for review, wait for the reload.                                                | Self-service in Slack.                                                                                                                 | Self-service in Slack for projects not in the file.                                                    |
| Who may change it                  | Homer must decide. Homer has no authorization today.                                                                                                  | Git decides: repository permissions and review. Nothing to build.                                                                | Homer must decide.                                                                                                                     | Homer must decide for the database part. The file part stays with operators.                           |
| Audit                              | Homer must provide it.                                                                                                                                | Git history and merge requests.                                                                                                  | Homer must provide it.                                                                                                                 | Homer for the database part, Git for the file part.                                                    |
| Code changes                       | Table, migration, commands, modal, authorization, audit, plugin listing, removal of the file path, rewrite of the tests that use the file as fixture. | Small: replace the static import by a read with reload. Per-entry error isolation.                                               | Same as (a) plus seeding. The file path stays in the code.                                                                             | Same as (a) without removing the file path. One merge rule.                                            |
| Operating cost                     | One table. No redeploy for a change. Backups now matter for configuration.                                                                            | A mounted file or a reachable URL. With a URL: a new outbound dependency, a credential, and behaviour to define when it is down. | Confusing: editing the file later does nothing for a project that was already seeded. Removing an entry from the file removes nothing. | One rule to explain: "the file wins". Operators can pin a sensitive project by keeping it in the file. |
| Installations happy with the file  | **Broken.** They must migrate.                                                                                                                        | Unchanged, plus reload.                                                                                                          | Changed silently: their file stops being the truth after the first start.                                                              | **Unchanged.** Nothing happens unless the operator turns Slack editing on.                             |
| Several instances                  | Fine if read from the database on each use.                                                                                                           | Each instance reloads on its own. Short windows where instances disagree.                                                        | As (a).                                                                                                                                | As (a).                                                                                                |
| Solves "no redeploy"               | Yes                                                                                                                                                   | Yes                                                                                                                              | Yes                                                                                                                                    | Yes                                                                                                    |
| Solves "no maintainer in the loop" | Yes, for whoever is authorized                                                                                                                        | Only if users can merge into the configuration repository                                                                        | Yes                                                                                                                                    | Yes                                                                                                    |

### What each option really costs

- **(a)** breaks every existing installation and deletes the review trail of
  the file. It buys nothing over (c2) except deleting about 90 lines.
- **(b)** is the cheapest and has the best security story, because Git already
  answers "who may change it" and "who changed it". It does not meet the stated
  goal unless teams are given merge rights on the configuration repository.
  For an installation that mounts the file from a ConfigMap, it would remove
  the redeploy with very little code. It is worth saying plainly: **if the real
  pain is the redeploy and not the maintainer review, (b) is the better
  answer**, and most of this document is unnecessary.
- **(c1)** has two sources of truth with an unclear winner. It is the option
  most likely to produce "I changed the file and nothing happened".
- **(c2)** costs everything (a) costs in new code, keeps the file code, and
  adds a precedence rule. It forces Homer to own authorization and audit for
  the database part. That is the real price of editing from Slack.

### Outcome

The maintainer chose **(c1): the file seeds the database once, then the
database is the truth.** The weakness named above for (c1), "I changed the
file and nothing happened", is handled by importing only into an empty table,
by a loud note in `UPGRADE.md`, and by removing the file in the next major
version (section 3.5).

---

## 3. Design

### 3.0 Decisions

| #   | Decision                                                                                                                                                                                                                                      | Where    |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| D1  | Existing files are imported once. The database is the source of truth.                                                                                                                                                                        | 3.5      |
| D2  | Same content as the file: same fields, same meaning, same defaults. The table adds who wrote the row, and the project path for display and search.                                                                                            | 3.1      |
| D3  | No authorization for now. Any Slack user who can run `/homer` can create, change and remove any configuration, from any channel. Accepted with the list of consequences.                                                                      | 3.3      |
| D4  | One sub-command, `/homer release config`, and one modal for create, change and remove.                                                                                                                                                        | 3.2      |
| D5  | The modal opens with no form. A new configuration starts only with the "New configuration" button. A change starts only when a configuration is loaded. With neither, nothing can be saved.                                                   | 3.2      |
| D6  | The release channel id and the notification channel ids are typed: one id, and a comma-separated list.                                                                                                                                        | 3.2      |
| D7  | The provider of the project has no default in the modal. The import reads a missing `provider` as `gitlab`, as the file does.                                                                                                                 | 3.2, 3.5 |
| D8  | Each release manager declares the providers it works with. The modal offers only the managers that fit. No fallback: a plugin that declares nothing is not offered. The manager a configuration already has stays selectable.                 | 3.2      |
| D9  | An existing configuration is loaded with the command and the project, or from the list of the current channel. A search over all configurations is an option that the operator turns on, because it needs a setting in the Slack application. | 3.2      |
| D10 | A change is announced in the affected channels and written to the log. No message in an installation-wide channel.                                                                                                                            | 3.4      |
| D11 | One major version, `v4.0.0`. One branch, one atomic commit per step, each reviewed before it is committed. A Docker image is built to test it. The import and the file go in `v5`.                                                            | 4        |

Costs of these decisions:

- Configuration becomes data. Losing the database loses it. Today the database
  holds only short-lived state (`data.ts:27-29`: rows are cleaned after 15
  days). Backups now matter.
- The review trail of the file (merge requests on the repository that holds
  it) is gone. Section 3.4 is what replaces it.
- Most release tests use the bundled file as their fixture. They need a new
  way to get their configuration (section 3.7).
- Homer gets one more environment variable and two ways to load a
  configuration.

### 3.1 Data model

One new table. One row per project. The columns are the fields of the file
(section 1.1), plus who wrote the row.

| Column                   | Type                       | Constraint              | Note                                                                                                                                                                                    |
| ------------------------ | -------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                     | `SERIAL`                   | primary key             | As the other tables                                                                                                                                                                     |
| `repoProvider`           | `VARCHAR(255)`             | `NOT NULL`              | Same column name as the other tables (`data.ts:62`). Model attribute `provider`. A file entry without `provider` is imported as `gitlab`.                                               |
| `projectId`              | `BIGINT`                   | `NOT NULL`              | Reuse `PROJECT_ID_ATTRIBUTE` (`data.ts:46-52`)                                                                                                                                          |
| `releaseChannelId`       | `VARCHAR(255)`             | `NOT NULL`              |                                                                                                                                                                                         |
| `notificationChannelIds` | `TEXT`                     | `NOT NULL`              | JSON array of channel ids, as `Releases` stores JSON (`data.ts:77-83`)                                                                                                                  |
| `releaseManager`         | `VARCHAR(255)`             | `NOT NULL`              | Plugin name. Resolved when read.                                                                                                                                                        |
| `releaseTagManager`      | `VARCHAR(255)`             | nullable                | One of the three built-in names                                                                                                                                                         |
| `hasReleasePipeline`     | `BOOLEAN`                  | `NOT NULL DEFAULT TRUE` | Same default as `startRelease.ts:25`                                                                                                                                                    |
| `description`            | `TEXT`                     | nullable                | Kept for parity with the file. Shown and searched in the modal.                                                                                                                         |
| `projectPath`            | `VARCHAR(255)`             | nullable                | `group/project` or `owner/name`, as the provider returned it at the last save. Only for display and search, never a key. Same idea as `repoSlug` on the other tables (`data.ts:65-66`). |
| `createdBy`              | `VARCHAR(255)`             | `NOT NULL`              | Slack user id, or `projects.json` for imported rows                                                                                                                                     |
| `updatedBy`              | `VARCHAR(255)`             | `NOT NULL`              | Slack user id of the last change                                                                                                                                                        |
| `createdAt`, `updatedAt` | `TIMESTAMP WITH TIME ZONE` | `NOT NULL`              | Sequelize defaults                                                                                                                                                                      |

`createdBy`, `updatedBy` and `projectPath` are the additions to the file's
content. With no authorization the first two are the only record of who wrote a row. The
path exists because a search over 100 rows cannot ask the provider for 100
names inside one Slack request.

Unique key: `(repoProvider, projectId)`. GitLab and GitHub ids collide
(`ConfigHelper.ts:80`). The file allows two entries for one project and the
first one silently wins (`ConfigHelper.ts:47-49`). The table forbids it. This
is the one place where the table is stricter than the file.

The migration is `src/core/migrations/2026.11.20T00.00.00.create-release-configs.ts`,
in the style of the initial schema migration: raw SQL in one transaction,
idempotent, with a `down`. It creates the table and a unique index named
`ReleaseConfigs_repoProvider_projectId_key`. It is an index and not a table
constraint, so that it is the same object that `sync({ alter: true })` builds
from the model in development.

Checked on 2026-11-20 against a throwaway Postgres 16: the migration runs up,
down and up again; `sync({ alter: true })` builds the same columns and the same
index on an empty database, and changes nothing on a migrated one; the model
maps the attribute `provider` to the column `repoProvider`; a second row for
the same provider and project is refused; a project id above the 32-bit limit
is stored and read back.

The migration creates the table only. It does not copy the file: a migration
runs once, and the copy needs the plugin and schema checks of the application
(section 3.5).

`cleanOldEntries` deletes old `Reviews` and `Releases` (`data.ts:97-115`). It
must not touch this table.

New functions in `data.ts`, following the existing ones: get all, get one by
`(provider, projectId)`, create, update, remove.

### 3.2 Slack experience

One sub-command, one modal. Everything stays under the existing `release`
prefixes.

#### The command

| Command                                               | Result                                                                                                                                                                            |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/homer release config`                               | The modal in its first state                                                                                                                                                      |
| `/homer release config <gitlab\|github> <id or path>` | The modal with the configuration of that project, ready to change. If the project has none: the first state, with the text "No release configuration for `<provider> <project>`". |
| `/homer release config` and anything else             | The usage text                                                                                                                                                                    |

- It works from any channel where Homer answers.
- `config` is one more word after `/homer release`, like `cancel` and `end`
  (`releaseRequestHandler.ts:25-36`). It is not a new Slack command, and it
  needs no change in the Slack application.
- `releaseRequestHandler` refuses every `/homer release …` in a channel
  without a configuration (`releaseRequestHandler.ts:18-23`). `config` must be
  dispatched **before** that gate.
- The refusal text names "the config file" (`releaseRequestHandler.ts:20`). It
  must name `/homer release config` instead.
- The provider word is required when a project is given. `/homer project add`
  has the same shape with an optional provider
  (`src/project/commands/add/addProjectRequestHandler.ts:25`, `:45-79`).
- The project is an id or a path (`group/project`, `owner/name`). GitLab shows
  the id on the project page. GitHub does not show a repository id in its
  pages, so the path is needed there. Homer resolves it with one provider
  call: `fetchProject` for a number, `searchProjects` for a name, as
  `project add` does. Several matches give an error that asks for the exact
  path or the id.
- A `trigger_id` lasts about 3 seconds. Homer opens a loading view first, then
  resolves the project and reads the table, then calls `views.update`, as
  `createReleaseRequestHandler.ts:19-29`.

#### One modal, three states

|                 | First state                 | "New" state                                                                                     | "Change" state                                              |
| --------------- | --------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| When            | `/homer release config`     | After a click on "New configuration"                                                            | After a configuration is loaded                             |
| Title           | "Release configuration"     | "New release configuration"                                                                     | "Change release configuration"                              |
| Form            | None                        | Empty. The release channel id is prefilled with the current channel. The provider has no value. | The values of the row. Provider and project are fixed text. |
| Submit button   | None. Nothing can be saved. | "Create"                                                                                        | "Save"                                                      |
| "Remove" button | —                           | —                                                                                               | Shown                                                       |

The top of the modal is the same in the three states:

| Block                          | Element                                                                                                    | Shown                                                                                                          |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Configurations of this channel | `static_select` of the configurations whose release channel is the current channel. Choosing one loads it. | When the channel has configurations. A release channel has a few projects, far below the limit of 100 options. |
| Find a configuration           | `external_select` with a search                                                                            | Only when the operator turned the search on (below)                                                            |
| New configuration              | button                                                                                                     | Always                                                                                                         |
| Help line                      | "To change a project of another channel: `/homer release config <gitlab\|github> <project>`"               | Always                                                                                                         |

Why this shape:

- One command covers create, change and remove.
- The user says what they do before they see a form. A typed project that has
  no configuration does not open a form for a new one, so a wrong id cannot
  create a configuration by accident.
- From either form, the top stays, so the user can switch without running the
  command again. A switch discards what was typed, without a warning. Accepted:
  the form is short.
- Each choice or click arrives as a `block_actions` request with the view, and
  Homer answers with `views.update`, the pattern the release modal uses for
  its project select
  (`src/release/commands/create/utils/updateReleaseProject.ts`). The new
  `release-config-…` actions need explicit `case`s in
  `releaseBlockActionsHandler.ts:23-43`: its `default` branch assumes the
  release modal (`releaseBlockActionsHandler.ts:45-51`).
- The state travels in `private_metadata` of the view (`new`, or the project
  reference of `src/core/utils/projectRef.ts:16-32`). The repository does not
  use that field yet. The server does not trust it: on submit it checks again
  that the row exists, or does not. A "create" for a project that has a row is
  refused, never turned into a change.

#### The form

| #   | Block                    | Element                                                                                      | Notes                                                                                                                                       |
| --- | ------------------------ | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Provider                 | `static_select`, required, no initial value                                                  | The options are the configured providers: GitLab, and GitHub when `isGithubConfigured()` (`github.ts:27-29`). Fixed text in "change" state. |
| 2   | Project                  | `plain_text_input`: id or path                                                               | Fixed text in "change" state: the key does not change.                                                                                      |
| 3   | Release manager          | `static_select`                                                                              | The installed managers that fit the provider (below).                                                                                       |
| 4   | Release tag manager      | `static_select`, optional                                                                    | The three built-ins, read from `ReleasePluginManager` (`ReleasePluginManager.ts:16-27`).                                                    |
| 5   | Release channel id       | `plain_text_input`                                                                           | One channel id.                                                                                                                             |
| 6   | Notification channel ids | `plain_text_input`                                                                           | Channel ids separated by commas. May be empty.                                                                                              |
| 7   | Options                  | checkbox "This project has a release pipeline"                                               | Checked by default, as `startRelease.ts:25`.                                                                                                |
| 8   | Description              | `plain_text_input`, optional                                                                 |                                                                                                                                             |
| 9   | Remove                   | button "Remove this configuration", with a confirm dialog (`buildReleaseMessage.ts:430-445`) | "Change" state only.                                                                                                                        |

**Channel ids are typed.** A typed id can be wrong in ways a picker cannot.
The checks below catch the format, not the meaning. Slack channel pickers
would return valid ids with no typing; they are a later, local change to two
blocks.

#### Release manager: a select of installed plugins

This is where the modal is deliberately stricter than the file. The file takes
any string and puts it in an import path with no check
(`configBuilder.ts:72-74`). That was acceptable while only operators wrote the
name. Now any Slack user writes it, and a name such as `../../something` would
import another module.

- Add a function that lists the files of the plugin directory, resolved
  relative to the compiled file as the migrator does
  (`src/core/services/migrator.ts:8`). It keeps `.js` and `.ts`, drops `.d.ts`
  and maps. Custom plugins are plain files copied into `dist/plugins`
  (`docs/PLUGIN_RELEASE.md:6`, `:12`; `examples/deploy/Dockerfile:6`).
- Keep those whose default export has `getReleaseStateUpdate` and
  `isReadyToRelease` (`src/release/typings/ReleaseManager.ts:84-98`), the
  shape check identity plugins already have (`userIdentity.ts:92-96`).
- Take the directory as a parameter with a default, as
  `loadUserIdentityResolvers` does (`userIdentity.ts:60-64`), for tests.
- **On submit, check the name against that list again.** A submitted value
  never reaches `import()`.

**Provider fit.** A manager is not tied to a provider today (security review,
finding C4). Any user could pair a GitHub repository id with
`defaultReleaseManager`, which then calls GitLab with that number
(`plugins/release/defaultReleaseManager.ts:83-96`).

- The `ReleaseManager` contract gets an optional `providers` list. The three
  built-ins declare theirs.
- The select holds only the managers that declare the chosen provider. The
  submit handler enforces it.
- No fallback: a plugin that declares nothing is not offered.
- This is not a break at run time. A plugin that declares nothing still loads,
  and the projects that use it release as before. It is one required line for
  plugin authors who want their manager in the list. `UPGRADE.md` and
  `docs/PLUGIN_RELEASE.md` must say so.

**The current manager stays selectable in "change" state.** An imported
configuration can name a manager that declares nothing, or one that does not
fit its provider. Without a rule, the user could not save any other field of
that configuration. So in "change" state the select always holds the manager
of the row, marked "(provider not declared)" or "(does not fit this
provider)", as the initial value. The submit handler accepts such a manager
only when it is the one the row already has. A row can keep it, never move to
it. A manager that is not installed is never accepted.

#### The optional search

A Slack `static_select` holds 100 options at most, so it cannot list every
configuration of a large installation (ManoMano has more than 100). Slack has
a select made for this, `external_select`: the user types, Slack asks Homer
for the options, and Homer answers with 100 at most. `min_query_length` sets
how many characters start a search; the default is 3.

Checked on 2026-11-19 against Slack's documentation (select menu element
reference and app manifest reference at `docs.slack.dev`): the two limits of
100, the default of 3, the "Options Load URL" and the manifest field
`message_menu_options_url`.

**The Options Load URL.** A Slack application has settings that say where
Slack sends things. Homer's application has one already, the "Request URL" of
_Interactivity & Shortcuts_: every button click and every modal submit goes
there (`manifest.json:56-59`, `README.md:330-341`). On the same page there is
a second field, "Options Load URL" under _Select Menus_. Slack calls it each
time a user opens or types in a search select. It is empty for Homer today.

To turn the search on, an operator does two things:

1. In the Homer application at `api.slack.com/apps`, page _Interactivity &
   Shortcuts_, under _Select Menus_, set _Options Load URL_ to the same value
   as the _Request URL_. Save. An application created from the new
   `manifest.json` has it already. An existing application is not changed by a
   new Homer image: the setting lives in Slack.
2. Set `RELEASE_CONFIG_SEARCH=true` for Homer.

**Why a variable.** Homer cannot detect a missing Options Load URL.

- Homer's bot token cannot read the settings of its own application. Slack has
  a method to export them, but it needs another kind of token, made by hand
  and short-lived (**not verified**, from memory).
- When the URL is missing, Slack does not call Homer at all. Homer sees no
  failed request. "The search does not work" and "nobody typed in the search"
  look the same from Homer.
- A guess (remember whether a search request ever arrived) is wrong after each
  restart and differs between instances. Not kept.

| `RELEASE_CONFIG_SEARCH` | Modal                                                                                                                                                                                               | Homer says                                                                |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Not set (default)       | No search field                                                                                                                                                                                     | One log line at start: the search is off, and the two steps to turn it on |
| `true`                  | The search field, and under it: "No result at all? The Options Load URL may be missing in Homer's Slack application. Ask the operators, or use `/homer release config <gitlab\|github> <project>`." | Nothing more                                                              |

So a user never sees a search field that cannot work, and `v4` needs no change
in Slack. The line under the search covers the one case Homer cannot rule out:
the variable is `true` and the URL is wrong.

What the search needs in the code:

| Change                    | Where                                                         | Note                                                                                                                                                                                                                                                                 |
| ------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Route the options request | `src/core/requestHandlers/interactiveRequestHandler.ts:14-24` | The switch knows `block_actions` and `view_submission`. Anything else is logged as an error. Add the type Slack sends for an `external_select` (`block_suggestion`, from memory) and route by `action_id` prefix, as the other two do.                               |
| Manifest                  | `manifest.json:56-59`                                         | Add `message_menu_options_url` with the `/interactive` URL.                                                                                                                                                                                                          |
| Search function           | `src/release/`                                                | Read all rows, keep those whose `projectPath`, `description` or project id contains the typed text, case-insensitive, sort by path, return the first 100. A few hundred rows are filtered in memory. No SQL `ILIKE`: the test double could not run it (section 3.7). |
| Option label              | —                                                             | `<projectPath or description or "project"> · <provider> <id>`, cut at 75 characters as `src/core/utils/truncateProjectPath.ts:1`. The value is the project reference.                                                                                                |
| Setting                   | `src/config.ts`                                               | `RELEASE_CONFIG_SEARCH`, read like the other variables.                                                                                                                                                                                                              |

**The project path.** The list of the channel and the search show a path, not
only an id. A row stores `projectPath` (section 3.1), because Homer cannot ask
the provider for 100 names inside one Slack request.

- At each save, Homer already calls the provider to validate the project. It
  stores the returned path.
- Imported rows have no path. After the import, a background task fetches the
  paths one by one. A failure is logged and leaves the path empty. It does not
  block the start, as `waitForNonReadyReleases` does not (`src/start.ts:36`).
  Until then the row is shown and found by its description or its id.
- A project renamed on the provider keeps its old path until its configuration
  is saved again. The path is a label, so the cost is a stale name in a list.

With no authorization, the search lets any Slack user read every release
configuration. The same content was in a repository file before.

#### Validation on submit

Answer with `response_action: 'errors'` on the block at fault, as
`releaseViewSubmissionHandler.ts:33-38`. Every check runs on the server from
the submitted values. Nothing from when the modal was opened is trusted
(security review, finding P1).

| Check                                                                                                 | Block                    | Message                                                                                                        |
| ----------------------------------------------------------------------------------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------- |
| A provider is chosen                                                                                  | Provider                 | "Choose GitLab or GitHub."                                                                                     |
| The project exists and Homer's token can read it                                                      | Project                  | "Homer cannot find `<input>` on GitLab. Check that Homer's account can see it."                                |
| Several projects match a path                                                                         | Project                  | "Several projects match. Use the exact path or the numeric id."                                                |
| "Create", and the project already has a row                                                           | Project                  | "This project already has a release configuration. Open it with `/homer release config <provider> <project>`." |
| The manager is installed                                                                              | Release manager          | "This release manager is not installed. Choose another one."                                                   |
| The manager declares the provider, or is the manager the row already has                              | Release manager          | "`<name>` does not support GitHub projects."                                                                   |
| A tag manager is set, or the manager has `buildReleaseModalView` (`buildReleaseModalView.ts:106-121`) | Release tag manager      | "Choose a tag manager. `<name>` does not build its own release form."                                          |
| The release channel id looks like a channel id (`C…` or `G…`, upper-case letters and digits)          | Release channel id       | "This is not a channel id. Open the channel details in Slack and copy the id at the bottom."                   |
| Each notification entry looks like a channel id                                                       | Notification channel ids | "`<entry>` is not a channel id. Separate ids with commas."                                                     |
| A release is in progress and the manager or the release channel changes (section 3.6)                 | the changed block        | "Release `<tag>` is in progress. End or cancel it before changing this."                                       |

Whether Homer can post in the channels is checked by doing. After the save,
Homer posts the announcement (section 3.4) in each channel. If a post fails,
the user gets a direct message that names the channels Homer could not reach,
as `notifyReleaseFailure` does (`releaseViewSubmissionHandler.ts:68-84`). The
configuration is kept. Refusing the save would need a channel lookup that the
code and the Slack test mock do not have today
(`config/jest/setupAfterEnv.ts:8-35`).

Slack expects the answer to a submission within about 3 seconds. The checks
cost one provider call and two database reads. The existing handler already
calls the provider before it answers (`releaseViewSubmissionHandler.ts:31`).

#### Slack behaviour to prove in a real workspace

The Slack test mock cannot show these. They are checked with the test image
(section 4), the first three before the modal is built, the last one before
the search.

| Behaviour                                                                                                                                                      | Why it matters                                                                 | If it is not as expected                                                                                                                                                             |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A modal without `submit` shows only "Close".                                                                                                                   | The first state must not be savable.                                           | Keep a submit button and refuse it on the server with an error on the first block.                                                                                                   |
| Slack keeps what the user typed in an input when the updated view has a block with the same `block_id`, and then ignores the new `initial_value`. From memory. | Loading a configuration or clicking "New configuration" would show stale text. | Put the state in the `block_id` of each input (a suffix with the project reference, or `new`), so the blocks of the new view are new blocks. Do it from the start: it costs nothing. |
| `private_metadata` comes back unchanged in `block_actions` and `view_submission`.                                                                              | It carries the state.                                                          | The server check on submit already covers a changed value.                                                                                                                           |
| The type of the options request and the time Homer has to answer.                                                                                              | The search route.                                                              | Adjust the route. The search is the last step and can move to a later version.                                                                                                       |

### 3.3 Authorization

**Decided: none for now, accepted by the maintainer.** Any Slack user who can run
`/homer` can create, change and remove any release configuration, from any
channel.

Is it a regression? It depends on who can change the file today.

|                                                   | With the file                                                                                                                                                                                                                                                              | With the modal                                                              |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Who can change a configuration                    | Whoever can get a change merged into the repository that holds the file. At ManoMano the maintainer states that anyone can modify it. **Not verified** here: that repository and its merge rules were not read. For another installation it is usually the operators only. | Any Slack user who can run `/homer`                                         |
| A second person sees the change before it applies | Yes, if the repository asks for a review. Not verified for ManoMano.                                                                                                                                                                                                       | No                                                                          |
| When it applies                                   | At the next deploy                                                                                                                                                                                                                                                         | At once                                                                     |
| Record                                            | Git history                                                                                                                                                                                                                                                                | `createdBy`, `updatedBy`, the messages in the affected channels, a log line |

So for ManoMano, if anyone can already merge into that repository, the set of
people does not grow. What changes is the delay, the review if there is one,
and the form of the record. For an installation where only operators can
change the file, the set of people does grow. `UPGRADE.md` must say so in the
`v4` section.

What any Slack user can do:

1. **Make Homer tag and release any project its token can write.** Create a
   configuration for the project with a channel they are in, then run
   `/homer release` there (`startRelease.ts:33-38`). The control that remains
   is the scope of `GITLAB_TOKEN` and `GITHUB_TOKEN`.
2. **Take over the releases of another team.** Change `releaseChannelId` of
   their project. `/homer release` stops working in their channel
   (`releaseRequestHandler.ts:18`) and works in the other one.
3. **Send or stop deployment notifications.** Add any channel id to
   `notificationChannelIds`, or remove a team's channel.
4. **Break a project's releases** by removing its configuration or choosing a
   manager that does not fit.

"Anyone in the company" may be wider than it sounds. Guests and Slack Connect
members who can run `/homer` in a shared channel are included. Whether the
workspace has such users is **not verified**.

What the design keeps, because it costs little and does not gate anyone:

- A user-supplied plugin name never reaches `import()` (section 3.2). Without
  this, a configuration field would be a way to load other modules.
- Every submitted value is validated again on the server.
- Every change is announced where it has an effect, with the name of the
  person (section 3.4). With no gate, visibility is the control.
- The change is refused while a release is in progress when it would break
  that release (section 3.6).

What Homer could check later, when "for now" ends. Nothing here is built now.

| Mechanism                                                          | Rests on                                                                                                                                              | Limit                                                                                                                                                   |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Operator list of Slack user ids (environment variable)             | The Slack user id, which Slack signs (`src/router.ts:15-29`)                                                                                          | All or nothing. A redeploy to change the list.                                                                                                          |
| The user is a member of the current release channel of the project | `conversations.members`. The manifest has `channels:read` and `groups:read` (`manifest.json:26-50`). The call is **not verified** and not used today. | Does not cover the first configuration of a project.                                                                                                    |
| The user is a maintainer of the project on the provider            | The identity resolvers, Slack to git (`userIdentity.ts:171-205`), then a member-permission call                                                       | The default mapping is a naming convention (`userIdentity.ts:33-39`, review P3). No permission endpoint is called today. Token scopes **not verified**. |

The check would go in one place, the submit handler, so adding it later does
not need a redesign.

### 3.4 Audit

1. **Columns.** `createdBy`, `updatedBy`, `createdAt`, `updatedAt`. They say
   who touched the row last, not what changed.
2. **A message in every affected channel.** After each create, change or
   removal, Homer posts in the release channel and in every notification
   channel, the old ones and the new ones. A channel that loses a project is
   told so. Example:

   > :homer: @alice changed the release configuration of project 1148
   > (GitLab).
   > • Release channel: #team-a-releases → #other
   > • Notifications removed: #team-a (this channel no longer receives
   > deployment messages for this project)

   Mention the user by id (`<@U…>`) and pass free text through `escapeText`
   (`src/core/services/slack.ts:42-47`).

3. **No message in an installation-wide channel.** The only such channel in
   Homer's configuration is `SLACK_SUPPORT_CHANNEL_ID` (`src/config.ts:38-41`).
   It is named in the help text and the home tab as the place to ask for help
   (`src/core/viewBuilders/buildHelpMessage.ts:18`, `:35`,
   `src/home/buildAppHomeView.ts:19`). Homer never posts there and may not be
   a member. With more than 100 projects, every change in a help channel is
   noise. The log line is the installation-wide record.
4. **One structured `logger.info` line** with the old and the new values.

These ship in the same step as the first write from Slack, not after it. With
no authorization they are the only thing that tells a team its configuration was changed.

Known weakness: Slack messages are not a tamper-proof log, and a retention
policy can delete them. A history table is left out (section 6).

### 3.5 Migration of existing files

**Rule.** At start, if the `ReleaseConfigs` table is empty, Homer copies the
entries of `projects.json` into it. After that the file is never read again.

Why "only when the table is empty":

- Copying missing entries at every start would bring back a configuration that
  a user removed in Slack, as long as the file still has it.
- "Empty table" is a state that an operator can reason about and can restore
  (truncate the table, restart) to import again.

Details:

- Where: after `connectToDatabase()` and before `waitForNonReadyReleases()`
  (`src/start.ts:24`, `:36`). A release that waits for readiness is resumed
  with its configuration already in the table.
- The copy runs inside `withAdvisoryLock` (`data.ts:374-385`), with the
  emptiness check inside the lock. Two instances that start together do not
  import twice.
- The copy uses the existing Ajv schema (`configBuilder.ts:16-51`). If the file
  fails the schema, nothing is copied, Homer logs an error and starts. The
  table stays empty, so the next start tries again. Until then
  `/homer release` answers "not set up", which is clearer than today's failure
  on every call (section 1.3).
- An entry without `provider` is copied as `gitlab`. This is the
  default of the file today (`ConfigHelper.ts:44`, `:76`). It applies to the
  import only.
- Rows get `createdBy` and `updatedBy` set to `projects.json`, and no
  `projectPath`. The paths are filled afterwards (section 3.2). Homer writes one
  summary log line. It posts no message.
- Entries that cannot be copied as they are:
  - a second entry for the same project: the first is copied, the others are
    logged. This matches today's "first one wins" (`ConfigHelper.ts:47-49`);
  - a release manager that is not installed: copied and logged. The row is
    then "broken" in the sense of section 3.6. Today it would break every
    project (section 1.3);
  - a tag manager name that is not a built-in: copied and logged. Today it is
    silently `undefined` (`configBuilder.ts:79-81`).

**The bundled example file must become empty.** The repository ships
`config/homer/projects.json` with a placeholder project (`1148`, channel
`C0XXXXXXXXX`). An installation that never replaced it would get that row
imported. The file becomes `{ "projects": [] }` in the same step, and the
example moves to the documentation.

**Other installations.** They do nothing. Their mounted or overlaid file is
imported at the first start of the new version. After that, changes to the
file have no effect. This must be loud in `UPGRADE.md` and in the import log
line, because "I changed the file and nothing happened" is the likely support
question. The import stays for all of `v4`. The import and the file are removed
in `v5` (section 4).

**Upgrade without downtime.**

1. Deploy the new version with the same file as today. The migration creates
   the table. The first start imports the file.
2. During a rolling deploy, old instances read the file and new instances read
   the table. Both hold the same values until someone changes a row in Slack.
3. A release in progress is not affected. A `Releases` row refers to the
   project only (section 1.6).
4. Stop editing the file. Remove it from the deployment repository before
   the move to `v5`.

**Rolling back.** Old code reads the file again. Changes made in Slack are not
in the file, so they are lost to the old code. Keep the file up to date by
hand for the first weeks, or accept that a rollback returns to the state of
the upgrade day. Rolling back the migration drops the table.

### 3.6 Runtime behaviour

**Caching: none.** `ConfigHelper` reads rows from the table on each call and
resolves plugin names to objects. Loaded plugin modules stay in
`ReleasePluginManager` as today.

- It is correct with several instances, with nothing to invalidate.
- Cost: one indexed query per call. The hot path is the deployment webhook
  gate (`deploymentHookHandler.ts:28-29`, `githubHookHandler.ts:354`), which
  runs for every deployment of every project that sends webhooks. Handlers on
  that path already make several queries when a release exists
  (`handleDeploymentEvent.ts:48`, `:99`). The pool is 5 connections by default
  (`src/config.ts:12`).
- Add a short time-based cache only if a measurement asks for it.

`ConfigHelper` keeps its four methods and their signatures. All are already
`async` (`ConfigHelper.ts:29-66`), so no call site of section 1.4 changes.

**Several instances.** Releases are not safe with several instances today
(section 1.10). This design does not fix that and does not make it worse. Two
users who save the same project at once: wrap the read-check-write of a save
in `withAdvisoryLock` keyed on the project. The last save wins and both are
announced.

**A configuration changes while a release is in progress.** Each step reads
the configuration again (section 1.6), so a change takes effect mid-release.

| Change                             | What would happen                                                                                                                                                                    | Rule                                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Notification channels, description | The next message goes to the new list. Harmless.                                                                                                                                     | Allowed any time.                                                                         |
| Tag manager, `hasReleasePipeline`  | Only read when a release is created or started (`buildReleaseModalView.ts:103-104`, `waitForReadinessAndStartRelease.ts:36-37`).                                                     | Allowed any time.                                                                         |
| Release manager                    | The next deployment event is read by another state machine (`handleDeploymentEvent.ts:108-112`). A waiting release keeps the old manager for up to 45 minutes.                       | Refused while a release exists for the project (`getProjectReleases`, `data.ts:247-256`). |
| Release channel                    | `chat.update` is sent to the new channel with the `ts` of a message in the old one (`handleDeploymentEvent.ts:135-150`, `endRelease.ts:61-77`, `cancelRelease.ts:97-113`). It fails. | Refused while a release exists.                                                           |
| Removal                            | Deployment webhooks are dropped at the gate (`deploymentHookHandler.ts:31-34`). A waiting release fails at `startRelease.ts:28`, before the tag is created (`:33`).                  | Refused while a release exists.                                                           |

"A release exists" means a `Releases` row exists. Rows are deleted when a
release ends, is canceled or completes (`endRelease.ts:79`,
`cancelRelease.ts:40`, `handleDeploymentEvent.ts:159`). A release that is
abandoned without `end` or `cancel` keeps its row until the 15-day cleanup and
blocks these three changes until then. The error message names the tag, so the
user can run `/homer release cancel` or `end` first.

A release can be created between the check and the save. The window is small
and the result is the middle column above, not data loss. Accepted. The same
hazards exist today on every redeploy of a changed file.

**A plugin name that is no longer valid.** An image can be rebuilt without a
plugin that a row names, and the import can copy such a row.

- Today one unknown manager breaks every project (section 1.3). That must not
  be reachable from data. Resolve each row on its own. A row that does not
  resolve is logged as an error and treated as "broken", not as "absent".
- For a broken row: `/homer release` in its channel says "The release manager
  `<name>` of project `<id>` is not installed. Change it with
  `/homer release config`." The lists of the modal show a warning on that row. Deployment
  webhooks for the project are acknowledged and ignored, with an error log.
- The submit handler never stores a name that is not installed.

### 3.7 Testing

The project's style, as found:

- Tests go through the real HTTP entry points with `supertest` on `app`, with
  signed Slack headers (`__tests__/utils/getSlackHeaders.ts`,
  `__tests__/release/createRelease.test.ts:7-8`, `:25`).
- GitLab and GitHub are faked at `fetch` (`__mocks__/fetch-mock.ts:16-28`,
  `__tests__/utils/mockGitlabCall.ts`, `__tests__/utils/mockGithubCall.ts`).
- Slack is a module mock with `views.open`, `views.update`,
  `chat.postMessage`, `chat.postEphemeral`
  (`config/jest/setupAfterEnv.ts:8-35`). It has no `views.push`. The design does not
  need it.
- **The database is not real.** `sequelize` is replaced by a hand-written
  in-memory double (`setupAfterEnv.ts:37`, `__mocks__/sequelize.ts`). Tests
  assert rows with `hasModelEntry` (`__mocks__/sequelize.ts:127-132`).
- Migrations are excluded from coverage (`jest.config.js:16-19`).

Limits of the double, and what they mean here:

| Limit                                                                         | Consequence                                                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `findAll` ignores `where` (`__mocks__/sequelize.ts:56-58`)                    | "Configurations of this channel" would return every row. Extend the double to honour plain equality and leave operator conditions alone, so callers that pass `Op.or` (`cancelReleaseRequestHandler.ts:26-29`) keep their behaviour. A test-only step of its own. |
| No unique constraints; `findOrCreate` always reports "not created" (`:72-83`) | The unique key cannot be tested. The save handler checks for an existing row itself, and that check is what the tests cover.                                                                                                                                      |
| `transaction` just runs the callback (`:120-124`)                             | `withAdvisoryLock` runs, but exclusion is not tested.                                                                                                                                                                                                             |
| No migration runs                                                             | The migration SQL and the model/migration match are covered by no test. Run `pnpm build`, `pnpm migrate` and `pnpm migrate:down` (`package.json:19-20`) against the Postgres of `docker-compose.yml`, and put the output in the pull request.                     |

**The existing release tests lose their fixture.** Most take the bundled file
(project `1148`, channel `C0XXXXXXXXX`,
`__tests__/release/createRelease.test.ts:31-35`). Two `jest.mock` the file
(`createReleaseProjectSelection.test.ts:25`,
`createReleaseConcurrentModalUpdates.test.ts:25`). Two mock `ConfigHelper`
(`__tests__/release/deploymentHook.test.ts:30-36`,
`__tests__/github/deployment.test.ts:63-71`). When `ConfigHelper` reads the
table and the bundled file is empty:

- Move the current example to a fixture, for example
  `__tests__/__fixtures__/projects.json`, and seed the table from it in
  `config/jest/setupAfterEnv.ts` **through the import function**. The existing
  assertions then stay as they are, and they prove that file content gives the
  same behaviour through the table. That is the differential check between the
  old reader and the new one.
- The two tests that `jest.mock` the file seed their own rows instead.
- The two tests that mock `ConfigHelper` keep working. New webhook cases go in
  a file that does not mock it.

Tests to write, test first, one behaviour each:

| Area                   | File                                                                                                                                                                                                                       | Cases                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Data functions         | extend `__tests__/core/services/data.test.ts`                                                                                                                                                                              | create, read by project with the provider in the key (the same id on both providers stays separate), read all, update, remove                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Plugin listing         | extend `__tests__/core/pluginManager/ReleasePluginManager.test.ts`; fixtures in a new `__tests__/__fixtures__/plugins/release/`, like `__tests__/__fixtures__/plugins/identity/` (`notAResolver.ts`, `brokenDirectory.ts`) | lists the managers of a directory; leaves out a file that is not a manager; leaves out a file that throws on import                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Import                 | new `__tests__/release/releaseConfigImport.test.ts`                                                                                                                                                                        | copies each entry of a file into an empty table; copies nothing when the table has a row; copies nothing from a file that fails the schema; keeps the first of two entries for one project; an entry without `provider` becomes `gitlab`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Reading                | new `__tests__/release/releaseConfigSource.test.ts`, through `/homer release` and the deployment webhooks, without mocking `ConfigHelper`                                                                                  | a project with a row can be released; a row with an unknown manager does not break the other projects; a project with a row gets its deployment notifications                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Modal                  | new `__tests__/release/releaseConfig.test.ts`, modelled on `__tests__/release/createRelease.test.ts`                                                                                                                       | the command opens the modal in a channel without configuration, with the "New configuration" button, no form and no submit; the button gives an empty form; a choice in the list of the channel gives the form with the values of the row; the input blocks of the two forms have different `block_id`s; a submit without a provider is refused; a manager that declares no provider is not offered, except the one the row already has; a "create" for a project that has a row is refused; submit stores the row; each row of the validation table returns `response_action: 'errors'` on the right block; a release manager name that is not installed is refused **on submit** even in a well-formed payload; change; remove; the three changes refused during a release |
| Command with a project | same file                                                                                                                                                                                                                  | `config gitlab <id>` opens the configuration of that project; `config github <owner/name>` resolves the path; a project without configuration gives the first state with the "no configuration" text; a project without the provider word gives the usage text                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Search off and on      | same file                                                                                                                                                                                                                  | without `RELEASE_CONFIG_SEARCH` the modal has no search field and shows the command; with it the modal has the search field and the line about the Options Load URL                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Search                 | same file                                                                                                                                                                                                                  | an options request returns the configurations whose path, description or id contains the text; it returns 100 options at most; it returns nothing for a text with no match                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Entry                  | same file                                                                                                                                                                                                                  | `/homer release` in a channel without configuration names `/homer release config` in its answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Announcement           | same file                                                                                                                                                                                                                  | a change is posted in the release channel and in each old and new notification channel                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Help                   | extend `__tests__/core/help.test.ts`                                                                                                                                                                                       | the help text names the new command                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Fixtures               | reuse `projectFixture`, `slackUserFixture`, `releaseFixture` under `__tests__/__fixtures__/`                                                                                                                               | no parallel fixture set                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

Property tests: the import has a round-trip invariant ("each valid file entry
reads back from the table as the same configuration"). The repository has no
property-testing library (`package.json`). Adding one is a dependency
decision. Open question 6.

---

## 4. Delivery plan

The feature ships as one major version, `v4.0.0` (the latest tag is `v3.0.1`).
The work is one branch. Each step below is one atomic commit. Each commit is
shown to the maintainer and committed only after the review. The tests pass at
each commit. A commit is an addition, a refactor or a behaviour change, never
a mix.

Why a major version: the file stops being read after the first start. That is
breaking for operators. Plugin authors have one line to add. `UPGRADE.md` gets
an "Upgrade to 4.x.x" section, in the form of the existing ones.

| #   | Step                                                                                                                                                                                        | Kind      | Visible change                                                                                  | Size                                                                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 1   | `ReleaseConfigs` model, migration, data functions and their tests. Nothing reads the table. The migration is run by hand against a local Postgres, and the output is shown with the commit. | Addition  | None                                                                                            | Small. One migration, one model, five functions.                                                                   |
| 2   | Test double: `findAll` honours plain-equality `where`.                                                                                                                                      | Test only | None                                                                                            | Small                                                                                                              |
| 3   | List the installed release managers, with the shape check and the directory parameter. Not called by production code yet.                                                                   | Addition  | None                                                                                            | Small                                                                                                              |
| 4   | Optional `providers` on `ReleaseManager`. The three built-ins declare theirs.                                                                                                               | Addition  | None                                                                                            | Small                                                                                                              |
| 5   | Import function: copies a file into an empty table, under the advisory lock. Not called at start yet.                                                                                       | Addition  | None                                                                                            | Small                                                                                                              |
| 6   | The cut-over. Start runs the import. `ConfigHelper` reads the table, each row resolved on its own. The bundled file becomes empty. Tests are seeded through the import. `UPGRADE.md`.       | Behaviour | The file is imported once, then ignored. Existing release tests pass with unchanged assertions. | Medium. The riskiest step.                                                                                         |
| 7   | `/homer release config`: the first state, the "New configuration" button, the form, validation, the announcements.                                                                          | Behaviour | Create a configuration from Slack                                                               | Large. If it is too large, the validation table lands in two commits. The announcements stay with the first write. |
| 8   | Load a configuration with `<provider> <id or path>` and from the list of the current channel. Change it, with the in-progress rules and the "current manager stays" rule.                   | Behaviour | Change a configuration                                                                          | Medium                                                                                                             |
| 9   | Remove, with the confirm dialog and the in-progress rule.                                                                                                                                   | Behaviour | Remove a configuration                                                                          | Small                                                                                                              |
| 10  | The search: options request route, `external_select`, `manifest.json`, `RELEASE_CONFIG_SEARCH`, background fill of `projectPath`.                                                           | Behaviour | The search, for installations that turn it on                                                   | Medium                                                                                                             |
| 11  | Documentation: `README.md:362-385`, `docs/github.md:66-69`, `docs/PLUGIN_RELEASE.md:15-27`, `docs/ARCHITECTURE.md:218-225`.                                                                 | Docs      | —                                                                                               | Small                                                                                                              |
| —   | Not in `v4`. In `v5`: remove the import and the file. An installation must start `v4` once before it moves to `v5`.                                                                         | Removal   | —                                                                                               | Small                                                                                                              |

Notes on the order:

- Step 6 needs steps 1 to 5.
- Between step 6 and step 7, a configuration can only be changed with SQL.
  With one branch and one version, no installation runs that state. Do not tag
  a release candidate between those two commits.
- Step 10 depends on Slack behaviour that is not proven yet (section 3.2). It
  can be the last commit of `v4` or move to a later minor version. Nothing
  else depends on it.

**The Docker image for tests.** Two ways, both existing:

- Build it from the branch with the repository `Dockerfile`. Nothing is
  published.
- Push a pre-release tag such as `v4.0.0-rc.1`. The publish workflow runs on
  tags that match `v*.*.*` (`.github/workflows/docker-publish.yml:3-6`). That
  the pattern accepts a `-rc.1` suffix, and which image tags it then produces,
  is **not verified**. On the upstream repository this publishes a public
  image, so it is the maintainers' decision.

**What to test with the image, in this order.**

1. Start `v4` on a copy of a database that ran `v3`, with the real
   `projects.json` (more than 100 entries). Check the imported rows and the
   log lines for entries that were not copied as they are.
2. Run a release from start to end on an imported project.
3. The Slack behaviours of section 3.2, in a real workspace.
4. The modal: create, load, change, remove, and each refusal during a release.
5. The search, with and without the Options Load URL.

---

## 5. Open questions

All the design decisions are taken (section 3.0). What is left has a default
that applies unless the maintainer objects.

| #   | Question                                                                                                                                                         | Default                                                                                                 |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 1   | Can anyone at ManoMano merge into the repository that holds `projects.json` without a review? It decides whether section 3.3 means "no change" or "less review". | Assumed as stated by the maintainer. Not read.                                                          |
| 2   | The name of the variable that turns the search on.                                                                                                               | `RELEASE_CONFIG_SEARCH`                                                                                 |
| 3   | Do imported rows get their project path from a background task after the import, or only when someone saves them?                                                | Background task. Without it, more than 100 imported rows are shown and found by id or description only. |
| 4   | Does the search ship in `v4.0.0` or in a later minor version?                                                                                                    | Last commit of `v4.0.0`, if the Slack checks pass.                                                      |
| 5   | Is the test image built from the branch, or published with a pre-release tag?                                                                                    | Built from the branch.                                                                                  |
| 6   | Add a property-testing library for the import round trip?                                                                                                        | No. A table of cases is enough for one function.                                                        |

### Points from the review of steps 1 to 3

A review of the first three commits left three points for the steps that use
the code. Each has a default.

| #   | Point                                                                                                                                                                                                            | Step | Default                                                                                                                  |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------ |
| 7   | A release manager that fails to load is left out of the list of installed managers. With the rule "a manager that is not installed is never accepted", a failure that passes blocks every save for its projects. | 7    | Load the list one time at start and keep it. A manager that fails at start is logged and stays out until the next start. |
| 8   | One row with a malformed `notificationChannelIds` makes the function that reads every row throw. Section 3.6 promises that a broken row does not stop the others.                                                | 6    | The read function skips and logs a row that it cannot parse.                                                             |
| 9   | A change reads the row, then writes it, with no transaction. Two changes at the same time: the last one wins.                                                                                                    | 8    | Accepted. The file had the same limit with two merges. The announcement in the channel shows each change.                |

---

## 6. Left out on purpose

- **Authorization** for release configuration, and for `/homer release`,
  `cancel`, `end`, `/homer project add` and review actions (security review
  C1, C2, P1). Section 3.3 lists what could be added later and where.
- **Signing Slack action values** (P1). The new handlers validate again on the
  server instead.
- **A message in an installation-wide channel** for every change. The affected
  channels and the log line are the record. An optional variable for one
  channel can come later.
- **A history table.** The channel messages and the log line are the trail.
- **A cache for rows.** Add it when a measurement asks for it.
- **Making releases safe with several instances.** Unchanged by this design.
- **Hot reload of `projects.json`** (option b) and a file that wins over the
  database (option c2).
- **A button on the release modal** that opens the configuration. The release
  modal does not open in a channel without configuration
  (`releaseRequestHandler.ts:18-23`) or when the configuration is wrong
  (`buildReleaseModalView.ts:117-121`), and a release manager can build the
  whole view itself (`buildReleaseModalView.ts:106-115`). Those are the cases
  where the configuration is needed. It can come later as a shortcut.
- **A "Set up releases" button** in the answer of `/homer release` when a
  channel has no configuration. The text names the command.
- **Channel pickers, and a check that Homer is a member of the channels.**
  Channel ids are typed.
- **A way to detect a missing Options Load URL.** Homer cannot (section 3.2).
- **A child table for notification channels, an index on
  `releaseChannelId`, a search in SQL.** A few hundred rows, read in one query.
- **Uploading or choosing plugin code from Slack.** Plugins stay code shipped
  in the image. Slack only picks among installed ones.
- **Changing the provider or the project of an existing configuration.**
  Remove and add again.
- **Per-entry tolerance and plugin-name checks in the file loader.** The file
  is read once more, by the import, which has its own rules (section 3.5).
- **Removing the duplicate tag manager registry** (`ConfigHelper.ts:11-15`
  and `ReleasePluginManager.ts:16-27`). A refactor nobody needs for this.
- **A generic "settings" abstraction.** One table and a few handlers under
  `src/release/`. If other per-project settings arrive as a second table with
  a second modal, that is the moment to look for what they share.

---

## 7. Differences between this design and the implementation

| Subject                                          | Design                                                               | Implementation                                                                                                                                                                                                          |
| ------------------------------------------------ | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start of a new configuration (section 3.2)       | One "New configuration" button, then a provider select in the form.  | One button for each provider: "New GitLab configuration", "New GitHub configuration". The form shows the provider as text. Slack cannot filter the release managers by another field of the form without a view update. |
| Modal titles                                     | "New release configuration", "Change release configuration".         | "New release config", "Change release config". A Slack modal title holds 24 characters at most.                                                                                                                         |
| Step 7 of the plan                               | One commit.                                                          | Two commits: the modal and its form, then the submit.                                                                                                                                                                   |
| Two saves at the same time (section 3.6)         | An advisory lock keyed on the project.                               | No lock: the last save wins (point 9 of section 5). Two creations of one project at the same time: the unique index refuses the second, and its user gets a generic Slack error.                                        |
| List of installed release managers (point 7)     | Loaded one time at start.                                            | Read from the plugin directory when a release manager is not loaded yet. A loaded release manager stays in memory.                                                                                                      |
| Fill of the project paths                        | A background task after the import.                                  | The task runs at each start, for the configurations that have no path.                                                                                                                                                  |
| A save that changes nothing                      | Not specified.                                                       | Nothing is written and nothing is announced. Notification channels in another order are not a change.                                                                                                                   |
| Description                                      | Free text.                                                           | Stored on one line, so that it cannot imitate the lines of an announcement.                                                                                                                                             |
| Checks on submit                                 | The table of section 3.2.                                            | The same, plus: a release tag manager that does not exist is refused.                                                                                                                                                   |
| A channel with a usable project and a broken one | The release command names the release manager that is not installed. | The release command names it only when no project of the channel is usable. Otherwise the broken project is left out of the list and logged.                                                                            |

Changed after the first test in a real Slack workspace (2026-11-25):

- The search looks only in what an option shows: the project path (the
  description when there is no path), the provider and the id. A match on a
  description that the option did not show looked like a wrong result.
- The two selects at the top of the modal have a block id that names the state
  of the modal. Slack kept the earlier choice of the list of the channel next
  to the form of a new configuration.
- The line under the search no longer names the Options Load URL. It says what
  to type, and to ask the team that runs Homer when the search never answers.

- The modal no longer has the line "To change a project of another channel:
  …". The help command gives the two forms of `/homer release config`.

- On the form of a new configuration, the line under the release channel says
  that the field is filled with the current channel. In the test, a project
  was created with the wrong release channel because the prefill was silent.

- GitLab did not find a project from its full path: its search needs
  `search_namespaces=true` for that (GitLab 19.2). Homer now adds it when the
  typed text has a `/`. This also applies to `/homer project add`.

Changed on 2026-12-14:

- With the search on, the list of the channel and the search are one select.
  With nothing typed, it shows the configurations of the current channel; a
  typed text finds a configuration of any channel. With the search off, the
  plain list of the channel stays. Not tried in Slack: the select uses
  `min_query_length: 0`, and Slack's documentation does not say that this
  asks for the options when the list opens.

Changed after the review of the pull request:

- A removal is announced in the channels even when Slack refuses the update
  of the modal.
- A save of a configuration reads the path of the project again, after the
  answer to Slack, so a renamed project gets its new name. The new path alone
  is not a change by the user and is not announced.

Changed after the second review of the pull request (2026-12-15):

- The import no longer depends on an empty table. Homer records it in a new
  `ReleaseConfigImports` table and runs it one time. Before, users who removed
  every configuration got the file imported again at the next start. A project
  that already has a configuration keeps it. The table is temporary: it goes
  away with the import and the file, in the next major version.
- Homer loads every installed release manager at its start. A release manager
  that calls another one through `getReleaseManager` could get nothing after a
  restart.
- A typed project is taken only from its exact path or its numeric id. A
  single search result with another path was taken before.
- The configuration modal shows a sentence when it cannot be built. It stayed
  on its loader before.
- The API routes answer 503 until the start is complete, so that no request
  reads the release configurations before the import.

Changed on 2026-12-24:

- The release channel and the notification channels are chosen in Slack
  channel pickers, not typed (sections 3.2 and 6). Slack fills the lists and
  gives the ids. Homer still does not check before the save that it is a
  member of the channels.
- A new configuration opened from a direct message starts with no release
  channel: the picker offers channels only.
- The submit of a modal that Homer 3.1.0 opened, with typed ids, is refused.
  Its notification channels would be read as none, and removed.
- When Slack refuses the form, the modal shows a sentence. Nothing happened
  after the click before.
- Tried in Slack: a new configuration, a change that adds a private channel to
  the notification channels, and a removal. The form of the change opens with
  the saved channels.
- Not tried in Slack: a private release channel, and what a picker does with a
  channel that it cannot offer. This is a channel that the user cannot see, an
  archived channel, or a group direct message. Slack's documentation does not
  say it. If the picker leaves out a notification channel, a save removes it,
  and the announcement names it. If the picker leaves out the release channel,
  the user must choose another one before any save.

Not proven in a real Slack workspace when this section was written: the four
behaviours of section 3.2, and whether GitLab finds a project from its full
path with the search call that Homer uses.
