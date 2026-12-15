import request from 'supertest';
import { app } from '@/app';
import { setStartupComplete } from '@/core/services/startup';
import { getSlackHeaders } from '../utils/getSlackHeaders';

describe('while Homer starts', () => {
  beforeEach(() => {
    setStartupComplete(false);
  });

  afterEach(() => {
    setStartupComplete(true);
  });

  it('answers that it is not available to a Slack command', async () => {
    const body = { channel_id: 'C1', text: 'help', user_id: 'U1' };

    const response = await request(app)
      .post('/api/v1/homer/command')
      .set(getSlackHeaders(body))
      .send(body);

    expect(response.status).toEqual(503);
  });

  it('answers that it is not available to a GitLab webhook', async () => {
    const response = await request(app)
      .post('/api/v1/homer/gitlab')
      .send({ object_kind: 'deployment' });

    expect(response.status).toEqual(503);
  });

  it('answers that it is not ready to the readiness check', async () => {
    const response = await request(app).get('/api/monitoring/readiness');

    expect(response.status).toEqual(503);
  });

  it('still answers the health check', async () => {
    const response = await request(app).get('/api/monitoring/healthcheck');

    expect(response.status).toEqual(200);
  });
});

describe('when Homer is started', () => {
  it('answers a Slack command', async () => {
    const body = { channel_id: 'C1', text: 'help', user_id: 'U1' };

    const response = await request(app)
      .post('/api/v1/homer/command')
      .set(getSlackHeaders(body))
      .send(body);

    expect(response.status).toEqual(200);
  });

  it('answers that it is ready to the readiness check', async () => {
    const response = await request(app).get('/api/monitoring/readiness');

    expect(response.status).toEqual(200);
  });
});
