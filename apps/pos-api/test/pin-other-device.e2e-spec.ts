import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

describe('PIN sign-in on a second device (a4-09)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
  });

  it('warns about the other device, never blocks, and stays quiet on the same one', async () => {
    const store = await createStore();
    const cashier = await createCashier(app, store);
    const second = await http()
      .post('/staff/devices')
      .set('Authorization', store.auth)
      .send({ name: 'Kasir belakang' })
      .expect(201);
    // The cashier's first sign-in (on the front device) had no other device to name.
    expect((await cashier.signIn().expect(200)).body.otherDevice).toBeNull();
    const signIn = (token: string) =>
      http()
        .post('/auth/pin')
        .set('X-Pos-Device', token)
        .send({ staffId: cashier.staffId, pin: '123456' });
    const there = await signIn(second.body.deviceToken).expect(200);
    expect(there.body.otherDevice).toMatchObject({ name: 'Kasir depan' });
    expect(there.body.sessionToken).toBeTruthy();
    // The first device again: the latest other session is the second device's.
    const back = await signIn(cashier.deviceToken).expect(200);
    expect(back.body.otherDevice).toMatchObject({ name: 'Kasir belakang' });
  });
});
