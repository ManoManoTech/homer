# Plugin System for Custom Release Manager

## Introduction

This document provides instructions on how to use the plugin system to add your own release manager to the Homer project.
You can create a project containing a `plugins/release` directory which will contain your release manager and build a new Docker image where `plugins/release` will be copied to `dist/plugins`.

## Steps to Add a Custom Release Manager

1. **Create a New Release Manager**
   - Navigate to the `plugins/release` directory in your Homer project.
   - Create `myOwnReleaseManager.js` and implement the logic(for now the types are not available as a standalone package but you can have the interface [here](../src/release/typings/ReleaseManager.ts)).
   - You have an implementation example with [defaultReleaseManager](../plugins/release/defaultReleaseManager.ts)
   - The file name is the name of the release manager. Use letters, digits, `_` and `-` only: Homer ignores a file with another dot in its name, such as `myOwnReleaseManager.test.js`.
   - The default export must have `getReleaseStateUpdate` and `isReadyToRelease`. A plain JavaScript file must be a CommonJS module that sets `__esModule`, as the [example](../examples/deploy/pugins/release/myReleaseManager.js) does. Homer does not list a file that does not have this shape.

2. **Declare the providers**
   - Add `providers` to the release manager: the list of the providers whose projects it can release.
     ```js
     const myOwnReleaseManager = {
       getReleaseStateUpdate,
       isReadyToRelease,
       providers: ['gitlab'],
     };
     ```
   - The values are `gitlab` and `github`.
   - The release configuration modal offers a release manager only for the providers that it declares. A release manager that declares none is offered for no new configuration. A project that already uses it is released as before.

3. **Use the Release Manager for a Project**
   - In Slack, run `/homer release config`.
   - Create the configuration of the project, or open it, and choose your release manager in the `Release manager` field.

4. **Deploy**
   - Build the plugins with Homer project before deploying the application.

## Conclusion

By following these steps, you can extend the Homer project with your own custom release manager using the plugin system.
Please only **add your own release managers or managers from trusted sources** to minimize security breaches in your Homer Slack application.
