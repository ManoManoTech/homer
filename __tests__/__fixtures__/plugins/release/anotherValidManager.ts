import type { ReleaseManager } from '@/release/typings/ReleaseManager';

const anotherValidManager: ReleaseManager = {
  async getReleaseStateUpdate() {
    return [];
  },
  async isReadyToRelease() {
    return false;
  },
};

export default anotherValidManager;
