import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import {
  createTestApp,
  getPrisma,
  resetDatabase,
  cleanUploadsDir,
} from './utils/test-app';
import { signup, createOrgAs, joinOrgAs, TINY_JPEG } from './utils/fixtures';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Status stories (e2e)', () => {
  let app: INestApplication;
  let server: any;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    prisma = getPrisma(app);
  });

  afterAll(async () => {
    await resetDatabase(prisma);
    await app.close();
    await cleanUploadsDir();
  });

  afterEach(async () => {
    await resetDatabase(prisma);
  });

  async function setupPair() {
    const a = await signup(server, { name: 'Alpha' });
    const org = await createOrgAs(server, a.accessToken, 'COACH');
    const b = await signup(server, { name: 'Bravo' });
    await joinOrgAs(server, b.accessToken, org.rosterCode);
    const c = await signup(server, { name: 'Charlie' });
    await joinOrgAs(server, c.accessToken, org.rosterCode);
    return { a, b, c, org };
  }

  it('creates text, image, and restricts audience', async () => {
    const { a, b, c } = await setupPair();

    const text = await request(server)
      .post('/status')
      .set('Authorization', `Bearer ${a.accessToken}`)
      .field('text', 'Scrim at 9')
      .field('kind', 'TEXT')
      .expect(201);
    expect(text.body.text).toBe('Scrim at 9');

    await request(server)
      .post('/status')
      .set('Authorization', `Bearer ${a.accessToken}`)
      .attach('file', TINY_JPEG, { filename: 'shot.jpg', contentType: 'image/jpeg' })
      .field('caption', 'Photo drop')
      .expect(201);

    const feedB = await request(server)
      .get('/status')
      .set('Authorization', `Bearer ${b.accessToken}`)
      .expect(200);
    expect(feedB.body.recent[0].items.length).toBeGreaterThanOrEqual(2);

    await request(server)
      .put('/status/privacy')
      .set('Authorization', `Bearer ${a.accessToken}`)
      .send({ mode: 'ONLY_SHARE_WITH', audienceUserIds: [b.user.id] })
      .expect(200);

    const restricted = await request(server)
      .post('/status')
      .set('Authorization', `Bearer ${a.accessToken}`)
      .field('text', 'Private note')
      .field('audienceMode', 'ONLY_SHARE_WITH')
      .field('audienceUserIds', JSON.stringify([b.user.id]))
      .expect(201);

    const feedC = await request(server)
      .get('/status')
      .set('Authorization', `Bearer ${c.accessToken}`)
      .expect(200);
    const charlieSeesPrivate = (feedC.body.recent as Array<{ items: Array<{ id: string }> }>)
      .flatMap((row) => row.items)
      .some((item) => item.id === restricted.body.id);
    expect(charlieSeesPrivate).toBe(false);

    await request(server)
      .get(`/status/item/${restricted.body.id}`)
      .set('Authorization', `Bearer ${c.accessToken}`)
      .expect(404);
  });

  it('records unique views, reactions, replies, mute, delete, and expiry', async () => {
    const { a, b } = await setupPair();
    const created = await request(server)
      .post('/status')
      .set('Authorization', `Bearer ${a.accessToken}`)
      .field('text', 'View me')
      .expect(201);

    await request(server)
      .post(`/status/item/${created.body.id}/view`)
      .set('Authorization', `Bearer ${b.accessToken}`)
      .expect(201);
    await request(server)
      .post(`/status/item/${created.body.id}/view`)
      .set('Authorization', `Bearer ${b.accessToken}`)
      .expect(201);

    const viewers = await request(server)
      .get(`/status/item/${created.body.id}/viewers`)
      .set('Authorization', `Bearer ${a.accessToken}`)
      .expect(200);
    expect(viewers.body.viewCount).toBe(1);

    await request(server)
      .put(`/status/item/${created.body.id}/reaction`)
      .set('Authorization', `Bearer ${b.accessToken}`)
      .send({ emoji: '❤️' })
      .expect(200);

    const reply = await request(server)
      .post(`/status/item/${created.body.id}/reply`)
      .set('Authorization', `Bearer ${b.accessToken}`)
      .send({ text: 'On my way' })
      .expect(201);
    expect(reply.body.channelKey).toMatch(/^dm:/);

    await request(server)
      .post(`/status/mute/${a.user.id}`)
      .set('Authorization', `Bearer ${b.accessToken}`)
      .expect(201);
    const mutedFeed = await request(server)
      .get('/status')
      .set('Authorization', `Bearer ${b.accessToken}`)
      .expect(200);
    expect(mutedFeed.body.muted.length).toBe(1);

    await request(server)
      .delete(`/status/mute/${a.user.id}`)
      .set('Authorization', `Bearer ${b.accessToken}`)
      .expect(200);

    await request(server)
      .delete(`/status/item/${created.body.id}`)
      .set('Authorization', `Bearer ${a.accessToken}`)
      .expect(200);
    await request(server)
      .get(`/status/item/${created.body.id}`)
      .set('Authorization', `Bearer ${b.accessToken}`)
      .expect(404);

    const again = await request(server)
      .post('/status')
      .set('Authorization', `Bearer ${a.accessToken}`)
      .field('text', 'Expire me')
      .expect(201);
    await prisma.userStatus.update({
      where: { id: again.body.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await request(server)
      .get(`/status/item/${again.body.id}`)
      .set('Authorization', `Bearer ${b.accessToken}`)
      .expect(404);
  });
});
