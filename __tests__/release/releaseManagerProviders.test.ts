import defaultReleaseManager from '@root/plugins/release/defaultReleaseManager';
import githubReleaseManager from '@root/plugins/release/githubReleaseManager';
import libraryReleaseManager from '@root/plugins/release/libraryReleaseManager';

describe('providers of the built-in release managers', () => {
  it('declares the default release manager for GitLab only', () => {
    expect(defaultReleaseManager.providers).toEqual(['gitlab']);
  });

  it('declares the library release manager for GitLab only', () => {
    expect(libraryReleaseManager.providers).toEqual(['gitlab']);
  });

  it('declares the GitHub release manager for GitHub only', () => {
    expect(githubReleaseManager.providers).toEqual(['github']);
  });
});
