import request from 'supertest';
import { app } from '@/app';
import { createReleaseConfig } from '@/core/services/data';
import { getSlackHeaders } from '../utils/getSlackHeaders';
import { makeReleaseConfig } from '../utils/makeReleaseConfig';

describe('release > channel whose release manager is not installed', () => {
  it('names the release manager and the project, and points to the configuration command', async () => {
    await createReleaseConfig(
      makeReleaseConfig({
        projectId: 12,
        projectPath: 'group/website',
        releaseChannelId: 'C1',
        releaseManager: 'missingReleaseManager',
      }),
    );
    const body = { channel_id: 'C1', text: 'release', trigger_id: 'triggerId' };

    const response = await request(app)
      .post('/api/v1/homer/command')
      .set(getSlackHeaders(body))
      .send(body);

    expect(response.text).toEqual(
      'The release manager `missingReleaseManager` of project `group/website` is not installed. Change it with `/homer release config` :homer-stressed:',
    );
  });
});
