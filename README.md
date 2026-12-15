![CI badge](https://github.com/ManoManoTech/homer/actions/workflows/ci.yaml/badge.svg)

# Homer

![Homer](docs/assets/homer256.png)

Homer is a **Slack** bot intended to help you to easily **share and follow
Gitlab merge requests**.

GitHub pull requests and releases are supported too: see the
[GitHub setup](docs/github.md) and the [support matrix](docs/github-support.md).

## Why Homer?

At ManoMano, we were a bit tired of reading Gitlab emails to try keeping up to
date with merge request updates.

Since we use Slack, we decided to create a bot that would help us to share our
merge requests to other developers and to track their progress, so we could
merge them more quickly:

![Slack message](docs/assets/slack/thread.png)

## How does it work?

Homer communicates with both **Slack** and **Gitlab** to get merge request
information and publish Slack messages.

![Architecture](docs/assets/archi-dark.png#gh-dark-mode-only)
![Architecture](docs/assets/archi-light.png#gh-light-mode-only)

## Usage

### Commands

Here are the available commands:

| Command                                            | Description                                                                                                                                                     |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/homer changelog`                                 | Display changelogs, for any Gitlab project, between 2 release tags.                                                                                             |
| `/homer project add <project_name\|project_id>`    | Add a Gitlab project to a channel.                                                                                                                              |
| `/homer project list`                              | List the Gitlab projects added to a channel.                                                                                                                    |
| `/homer project remove`                            | Remove a Gitlab project from a channel.                                                                                                                         |
| `/homer release`                                   | Create a release for configured Gitlab project in a channel.                                                                                                    |
| `/homer release config`                            | Create, change or remove the release configuration of a project.                                                                                                |
| `/homer release config <gitlab\|github> <project>` | Open the release configuration of one project, given by its id or its path.                                                                                     |
| `/homer review <search>`                           | Share a merge request on a channel.<br />Searches in title and description by default.<br />Accepts merge request URLs and merge request IDs prefixed with "!". |
| `/homer review list`                               | List ongoing reviews shared in a channel.                                                                                                                       |

### Share a merge request using Homer

To share a merge request in a Slack channel using Homer, you have to follow the
following steps:

#### 1. Make Homer notified of changes happening in the Gitlab project

To keep up to date the Slack messages it creates, Homer needs to be notified
when something occurs on the related merge requests.

To do so, you need to set up a webhook in the Gitlab project of your merge
request:

- Ask for Homer's `GITLAB_SECRET` to the person that manages Homer in your
  organisation.

- Go to the `Webhooks` setting page of your Gitlab project.

  ![Webhooks menu](docs/assets/gitlab/webhooks-menu.png)

- Enter the following URL: `HOMER_BASE_URL/api/v1/homer/gitlab`.

  `HOMER_BASE_URL` should also be provided by the person that manages Homer in
  your organisation.

  ![Webhook URL](docs/assets/gitlab/webhook-url.png)

- Enter the value of `GITLAB_SECRET` in `Secret token` field.

  ![Webhook secret](docs/assets/gitlab/webhook-secret.png)

- Check the following checkboxes: `Push events`, `Comments`,
  `Merge request events`.

  ![Webhook secret](docs/assets/gitlab/webhook-triggers.png)

- Click on the `Add webhook` button on the bottom of the page.

  ![Webhook secret](docs/assets/gitlab/webhook-add.png)

- Make sure that the Gitlab user linked to your `GITLAB_TOKEN` has at least the
  `Maintainer` role in your project:
  - Go to the `Projects members` page:

    ![Members menu](docs/assets/gitlab/members-menu.png)

  - Use the search bar to find the information of the user.

  - Check that the role in `Max role` is at least `Maintainer`.

#### 2. Add the Gitlab project to a Slack channel

If it is the first time that you share a merge request of the Gitlab project in
a Slack channel, you have to link them.

Inside the Slack channel, run one of the following commands:

- `/homer project add PROJECT_ID`
- `/homer project add PROJECT_NAME`

> [!WARNING]
> If you want to use Homer in a private channel, you need to invite it to the
> channel first.

#### 3. Share the merge request

##### Using the `/homer review` command

To share a Gitlab merge request to a Slack channel, use the
`/homer review <search>` command.

You can provide a merge request ID prefixed with `!`, e.g.: `/homer review !128`.

If you want to get an overview of merge requests that are still being reviewed
(meaning they are not merged yet), use `/homer review list`.

##### Using the `homer-review` or `homer-mergeable` gitlab label

If you want to share a merge request in a Slack channel, you can add one of the following label to your merge request:

- `homer-review`: Homer will share the merge request in the channel linked to the Gitlab project.
- `homer-mergeable`: Homer will share the merge request in the channel linked to the Gitlab project, when it is mergeable or waiting for an approval.

More information about the labels can be found in the [Gitlab documentation](https://docs.gitlab.com/user/project/labels/).

## Install

> [!NOTE]
> Homer can be installed by either manually cloning the git repository or by using the package provided.
> Check the [deploy example](./examples/deploy/) to see how to deploy using the package.

### 1. Create the Slack app

- Go to https://api.slack.com/apps/.
- Click on `Create New App`.

  ![Create New App](docs/assets/slack/create-new-app.png)

- Select `From an app manifest`.

  ![From app manifest](docs/assets/slack/app-manifest.png)

- Select the right workspace and click on `Next`.

  ![Select workspace](docs/assets/slack/select-workspace.png)

- Copy the content of [manifest.json](./manifest.json) file and paste it in the
  Slack webapp modal.

  ![Manifest modal](docs/assets/slack/manifest-modal.png)

- Create the app and enjoy.

### 2. Add Slack emojis

Homer uses custom emojis when posting messages. To have them properly
displayed, you will need to add all the emojis under [emojis](./emojis) to your
Slack organisation.

Review messages also show the `:gitlab:` or `:github:` emoji next to the
project name. Add them with the logo of each provider if your workspace does not
have them yet.

![Customize menu](docs/assets/slack/customize-menu.png)

### 3. Prerequisites

Be sure to have all those installed:

- [Docker Compose](https://docs.docker.com/compose/install/).
- [Node.js@24](https://nodejs.org/en/). You can use a version manager like
  [nvm](https://github.com/nvm-sh/nvm).
- [pnpm@10](https://pnpm.io/installation). pnpm is enabled via corepack (included in Node.js 16.13+).

### 4. Set the necessary environment variables

Create a `.env` file containing the following variables:

- `API_BASE_PATH` (default value: `/api/v1/homer`)

  This is the base path that will be used to build the API URL to call homer, for example `https://homer.com<API_BASE_PATH>/command`.

- `GITLAB_SECRET`

  This is a user generated secret, so you can put any value.

  It will be used later to set up Gitlab webhooks to allow Homer to verify
  that Gitlab→Homer calls are authentic.

- `GITLAB_TOKEN`

  If you don't already have one, you need to create a project access token on
  Gitlab by following the
  [dedicated documentation](https://docs.gitlab.com/ee/user/project/settings/project_access_tokens.html#create-a-project-access-token).

  This token allows Homer to use the Gitlab API.

- `SLACK_SIGNING_SECRET`
  - Go to the [Slack apps page](https://api.slack.com/apps/) of your
    organisation.
  - Click on your app.
  - Find `Signin Secret` input in `App credentials` section.

    ![Signin secret](docs/assets/slack/signin-secret.png)

  This secret allows Homer to verify that Slack→Homer calls are authentic.

- `SLACK_BOT_USER_O_AUTH_ACCESS_TOKEN`
  - Go to the [Slack apps page](https://api.slack.com/apps/) of your
    organisation.
  - Click on your app.
  - Click on `OAuth & Permissions` in `Features` menu.

    ![OAuth menu](docs/assets/slack/oauth-menu.png)

  - Copy the `Bot User OAuth Token`.

    ![OAuth token](docs/assets/slack/oauth-token.png)

- `EMAIL_DOMAINS`

  Email domains of your organization (separated by comma),
  for instance `my-domain.com,ext.my-domain.com`.
  Used by the default `emailDomainConvention` user identity resolver to find Slack users from Gitlab username.
  Note that this resolver assumes your org uses the same naming scheme for emails and gitlab username;
  if it doesn't, see `USER_IDENTITY_RESOLVERS`.

- `USER_IDENTITY_RESOLVERS`

  Comma-separated list of the resolvers used, in order, to find the Slack user behind a Gitlab user.
  Each entry is either the built-in `emailDomainConvention` or the file name of your own plugin in `plugins/identity/`.
  Default value is `emailDomainConvention`. See this dedicated [page](./docs/PLUGIN_USER_IDENTITY.md) for more details.

- `GITLAB_URL`

  The gitlab URL of your organization

- `TICKET_MANAGEMENT_URL_PATTERN`

  The ticket management URL pattern for your organization, this is used to generate a link to the ticket in the changelog.
  It must contain the `{ticketId}` matcher to be replaced by the ticket ID, for instance `https://my-ticket-management.com/view/{ticketId}`.

- `SLACK_SUPPORT_CHANNEL_ID`

  This slack channel id is used to build a link displayed when a user enters the help command. People having trouble with Homer can be helped on this support channel.

- `SLACK_SUPPORT_CHANNEL_NAME`

  This slack channel name is displayed when a user enters the help command. People having trouble with Homer can be helped on this support channel.

- `SLACK_CHANNEL_NOTIFICATION_THRESHOLD`

  Maximum number of channels allowed before skipping notifications. If the number of channels linked to a project exceeds this threshold, no notifications will be sent. Default value is `3`.

- `REQUEST_BODY_SIZE_LIMIT`

  Maximum size of incoming HTTP request bodies, applied to both
  `express.json` and `express.urlencoded`. Default value is `5mb` —
  GitLab webhook payloads regularly exceed the previous `500kb` cap
  when merge requests carry long descriptions, many commits, many
  labels or large notes. Accepts any value supported by the
  [`bytes`](https://www.npmjs.com/package/bytes) library (e.g.
  `1mb`, `10mb`). When a payload still exceeds the configured limit
  the request is rejected by the parser and a structured
  `request body exceeded size limit` error is logged with the
  request's `Content-Length` for observability.

- `RELEASE_CONFIG_SEARCH` (default value: not set)

  Set it to `true` to show a search field in the release configuration modal.
  The search also needs the `Options Load URL` of the Slack app, see
  [Configure releases](#7-configure-releases). Leave it unset if that URL is
  not set: Homer cannot see whether it is, and the search would find nothing.

To use Homer with **GitHub** repositories, see the
[GitHub setup](docs/github.md) and set the `GITHUB_*` variables it lists.

If you want Homer to connect to an **external PostgreSQL database**, you can set
the following variables:

- `POSTGRES_DATABASE_NAME`: database name. Default value is `homer`.
- `POSTGRES_HOST`: host of the database.
- `POSTGRES_PASSWORD`: password used when connecting to the database.
- `POSTGRES_PORT`: port where the database listens. Default value is `5432`.
- `POSTGRES_USER`: username used when connecting to the database. Default value is `homer`.
- `POSTGRES_POOL_MAX`: maximum number of connections in the pool. Default value is `5`.
  Increase (e.g. `10`–`20`) for persistent server deployments; keep low for serverless.
- `POSTGRES_POOL_MIN`: minimum number of connections kept alive. Default value is `0`.
  Set to `0` for serverless deployments to avoid holding idle connections.
- `POSTGRES_POOL_IDLE`: milliseconds before an idle connection is released. Default value is `10000`.
- `POSTGRES_POOL_ACQUIRE`: milliseconds to wait for a connection before throwing. Default value is `30000`.

### 5. Install and run

```bash
# Clone the repo
git clone https://github.com/ManoManoTech/homer.git

# Go to directory that was just created
cd homer

# Enable pnpm (if not already enabled)
corepack enable

# Install dependencies
pnpm install

# Start the database Docker container
docker compose up -d

# Build Homer
pnpm build

# Start Homer
pnpm start
```

To check that Homer is working properly:

- **Liveness**: `GET /api/monitoring/healthcheck` — returns `🍩` if the process is running.
- **Readiness**: `GET /api/monitoring/readiness` — returns `ready` (200) if the database connection is healthy, or `503` if not.

### 6. Make your local instance of Homer reachable from outside

- On another terminal, open an HTTP bridge using [ngrok](https://ngrok.com/):
  `npx ngrok http localhost:3000`.
- Copy the `Forwarding` URL (ex: `https://d59a-176-179-182-210.ngrok.io`).
- Go to the [Slack apps page](https://api.slack.com/apps/) of your organisation.
- Click on your app.
- Click on `Interactivity & Shortcuts` in `Features` menu.

  ![Interactivity menu](docs/assets/slack/interactivity-menu.png)

- In `Request URL`, replace `https://HOMER_BASE_URL` by the URL you copied
  above.

  ![Interactivity URL](docs/assets/slack/interactivity-url.png)

- Click on `Save Change` button.

  ![Interactivity save button](docs/assets/slack/interactivity-save.png)

- Click on `Slash Commands` in `Features` menu.

  ![Slash menu](docs/assets/slack/slash-menu.png)

- Click on edit button.

  ![Slash edit button](docs/assets/slack/slash-edit.png)

- In `Request URL`, replace `https://HOMER_BASE_URL` by the URL you copied
  above.

  ![Slash URL](docs/assets/slack/slash-url.png)

- Click on `Save` button.

  ![Slash save button](docs/assets/slack/slash-save.png)

You should now be able to use Homer commands on Slack 🎉

### 7. Configure releases

Homer keeps the release configuration of each project in its database. Users
create and change it from Slack, in any channel:

| Command                                            | Result                                                   |
| -------------------------------------------------- | -------------------------------------------------------- |
| `/homer release config`                            | Opens the release configuration modal.                   |
| `/homer release config <gitlab\|github> <project>` | Opens the modal on one project, given by its id or path. |

In the modal:

- **New GitLab configuration** or **New GitHub configuration** shows an empty
  form.
- **Configurations of this channel** lists the projects that are released from
  the current channel. Choose one to change or remove its configuration. With
  the search on (see below), this list and the search are one field.

A configuration has these fields:

| Field                    | Value                                                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Project                  | The id of the project, or its path (`group/project`, `owner/name`). It cannot change after the creation.                        |
| Release manager          | One of the installed release managers that support the provider of the project.                                                 |
| Release tag manager      | `semanticReleaseTagManager`, `federationReleaseTagManager` or `stableDateReleaseTagManager`.                                    |
| Release channel id       | The id of the channel where `/homer release` creates the releases of the project. Find it at the bottom of the channel details. |
| Notification channel ids | The ids of the channels that receive the deployment messages, separated by commas.                                              |
| Options                  | Whether the project has a release pipeline.                                                                                     |
| Description              | Free text.                                                                                                                      |

Things to know:

- **Any Slack user can create, change or remove a configuration.** After each
  change, Homer posts what changed in the release channel and in the
  notification channels of the project, the old ones and the new ones.
- Homer must be a member of these channels. If it cannot post in one, it tells
  the user in a direct message, and keeps the configuration.
- While a release of a project is in progress, Homer refuses to change its
  release manager or its release channel, and refuses to remove its
  configuration. End or cancel the release first.

#### Optional: the search

An installation with many projects can turn the list of the modal into a
search. The field then shows the projects of the current channel when it
opens, and finds a project of any channel from its path or its id:

1. In the [Slack apps page](https://api.slack.com/apps/), open your app, then
   `Interactivity & Shortcuts`. Under `Select Menus`, set `Options Load URL` to
   the same value as `Request URL`. Save. An app created from the current
   `manifest.json` has it already.
2. Set `RELEASE_CONFIG_SEARCH=true` for Homer.

Do both, in this order. Homer cannot see the settings of its Slack app: with
the variable set and no `Options Load URL`, the search finds nothing.

#### Upgrading from `config/homer/projects.json`

Before version 4, the release configuration was the file
`config/homer/projects.json`. Homer imports this file one time, at the first
start of version 4. After that, it does not read the file. See
[UPGRADE.md](UPGRADE.md).

### 8. Add your own release manager

A simple plugin system enables the addition of custom release managers. See this dedicated [page](./docs/PLUGIN_RELEASE.md) for more details.

### 9. Match Gitlab users to Slack users your own way

By default Homer finds a Slack user by trying `<gitlab username>@<domain>` for each domain of `EMAIL_DOMAINS`. If your usernames don't follow your email naming scheme, you can provide your own user identity resolver as a plugin (for instance one that queries your company directory). See this dedicated [page](./docs/PLUGIN_USER_IDENTITY.md) for more details.

### 10. Examples

You can find some [examples](./examples/) to add your own configuration, plugins and how to deploy.

## Database migrations

In production (`NODE_ENV=production`), Homer uses [umzug](https://github.com/sequelize/umzug) to manage database schema changes instead of `sequelize.sync()`. In development, `sync({ alter: true })` is still used for convenience.

### Creating a new migration

1. Create a new file in `src/core/migrations/` following the naming convention:

   ```
   YYYY.MM.DDTHH.MM.SS.description.ts
   ```

   Example: `2026.04.15T12.00.00.add-index-on-reviews.ts`

2. Export `up` and `down` functions:

   ```typescript
   import type { Migration } from '@/core/services/migrator';

   export const up: Migration = async ({ context: queryInterface }) => {
     // Apply changes
   };

   export const down: Migration = async ({ context: queryInterface }) => {
     // Revert changes
   };
   ```

3. Build (`pnpm build`) and test locally before deploying.

### CLI commands

After building, you can manage migrations manually:

```bash
pnpm migrate          # Apply all pending migrations
pnpm migrate:down     # Revert the last applied migration
pnpm migrate:status   # List executed and pending migrations
```

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md).
