import type { ReleaseManager } from '@/release/typings/ReleaseManager';

const validManager: ReleaseManager = {
  async getReleaseStateUpdate() {
    return [];
  },
  async isReadyToRelease() {
    return true;
  },
};

export default validManager;
