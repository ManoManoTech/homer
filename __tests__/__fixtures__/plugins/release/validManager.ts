import type { ReleaseManager } from '@/release/typings/ReleaseManager';

const validManager: ReleaseManager = {
  async getReleaseStateUpdate() {
    return [];
  },
  async isReadyToRelease() {
    return true;
  },
  providers: ['gitlab'],
};

export default validManager;
