# Homer Deployment Example

This is an example project of how to use the Homer open source [image](https://github.com/ManoManoTech/homer/pkgs/container/homer) to build and deploy your own version.

- `pugins/release/myReleaseManager.js` is a custom release manager. See [PLUGIN_RELEASE.md](../../docs/PLUGIN_RELEASE.md).
- `config/homer/projects.json` is the release configuration of the versions before 4. Homer imports it one time, at the first start of version 4, then does not read it. A new installation does not need it: create the configurations in Slack with `/homer release config`. See [UPGRADE.md](../../UPGRADE.md).
