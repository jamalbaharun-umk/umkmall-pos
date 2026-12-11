import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

type Setup = {
  visible: boolean;
  complete: boolean;
  doneCount: number;
  steps: { key: string; done: boolean; to: string }[];
};

/**
 * UMK-2385 RM7 (design 74): Mulai saves the business type alone and says when to offer Restaurant mode; the dashboard
 * card "Siapkan toko makan minum" shows five steps while the mode is on and hides once all are done.
 */
describe('restaurant onboarding (UMK-2385 RM7)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
  });

  const post = (auth: string, url: string, body: object = {}) =>
    http().post(url).set('Authorization', auth).send(body);
  const put = (auth: string, url: string, body: object) =>
    http().put(url).set('Authorization', auth).send(body);
  const get = (auth: string, url: string) =>
    http().get(url).set('Authorization', auth);
  const done = (r: { body: Setup }) =>
    Object.fromEntries(r.body.steps.map((x) => [x.key, x.done]));

  it('saves the business type before the store has a name and suggests the mode for food kinds only', async () => {
    const s = await createStore();
    const cafe = await put(s.auth, '/store/profile/business-type', {
      businessType: 'cafe',
    }).expect(200);
    expect(cafe.body).toMatchObject({
      businessType: 'cafe',
      name: '',
      restaurantSuggested: true,
    });
    for (const kind of ['restaurant', 'bakery', 'catering', 'fnb'])
      expect(
        (
          await put(s.auth, '/store/profile/business-type', {
            businessType: kind,
          }).expect(200)
        ).body.restaurantSuggested,
      ).toBe(true);
    for (const kind of ['retail', 'other'])
      expect(
        (
          await put(s.auth, '/store/profile/business-type', {
            businessType: kind,
          }).expect(200)
        ).body.restaurantSuggested,
      ).toBe(false);

    // The profile's name is still to fill: "Profil dan struk" stays open on Kelengkapan toko.
    const board = await get(s.auth, '/summaries/setup').expect(200);
    expect(
      (board.body.steps as { key: string; done: boolean }[]).find(
        (x) => x.key === 'profile',
      )?.done,
    ).toBe(false);
    // Saving the type again keeps a name the owner already gave.
    await put(s.auth, '/store/profile', {
      name: 'Kedai Sari',
      businessType: 'retail',
    }).expect(200);
    const kept = await put(s.auth, '/store/profile/business-type', {
      businessType: 'restaurant',
    }).expect(200);
    expect(kept.body).toMatchObject({
      name: 'Kedai Sari',
      businessType: 'restaurant',
    });

    await put(s.auth, '/store/profile/business-type', {
      businessType: 'kapal',
    }).expect(422);
    await put(s.auth, '/store/profile/business-type', {
      businessType: 'cafe',
      tenantId: s.tenantId,
    }).expect(422);
    const c = await createCashier(app, s, ['sales.create']);
    await put(c.auth, '/store/profile/business-type', {
      businessType: 'cafe',
    }).expect(403);
  });

  it('shows the five steps while the mode is on and hides the card once all are done', async () => {
    const s = await createStore();
    const off = await get(s.auth, '/restaurant/setup').expect(200);
    expect(off.body).toMatchObject({ visible: false, doneCount: 0 });

    await put(s.auth, '/restaurant/settings', { enabled: true }).expect(200);
    let r = await get(s.auth, '/restaurant/setup').expect(200);
    expect(r.body.visible).toBe(true);
    expect((r.body as Setup).steps.map((x) => x.key)).toEqual([
      'menu_options',
      'order_types',
      'printer',
      'kitchen_tickets',
      'bundle',
    ]);
    // Turning the mode on is not choosing the order types.
    expect(done(r).order_types).toBe(false);

    const cat = await post(s.auth, '/catalog/categories', {
      name: 'Minuman',
    }).expect(201);
    const kopi = await post(s.auth, '/catalog/products', {
      categoryId: cat.body.id,
      name: 'Es Kopi',
      sellingPrice: 18_000,
    }).expect(201);
    const teh = await post(s.auth, '/catalog/products', {
      categoryId: cat.body.id,
      name: 'Es Teh',
      sellingPrice: 5_000,
    }).expect(201);

    const manis = await post(s.auth, '/catalog/option-groups', {
      name: 'Manis',
      minSelect: 1,
      maxSelect: 1,
      options: [{ name: 'Normal' }, { name: 'Kurang' }],
    }).expect(201);
    await put(s.auth, `/catalog/products/${kopi.body.id}/option-groups`, {
      groupIds: [manis.body.id],
    }).expect(200);
    await put(s.auth, '/restaurant/settings', {
      defaultOrderType: 'takeaway',
    }).expect(200);
    // A till's test print: a cashier may report it, and a repeat changes nothing.
    const c = await createCashier(app, s, ['sales.create']);
    await post(c.auth, '/restaurant/setup/printer').expect(204);
    await post(s.auth, '/restaurant/setup/printer').expect(204);
    await post(s.auth, '/kitchen/stations', {
      name: 'Bar',
      categoryIds: [cat.body.id],
    }).expect(201);
    r = await get(s.auth, '/restaurant/setup').expect(200);
    expect(done(r)).toEqual({
      menu_options: true,
      order_types: true,
      printer: true,
      kitchen_tickets: true,
      bundle: false,
    });
    expect(r.body).toMatchObject({ visible: true, doneCount: 4 });

    const paket = await post(s.auth, '/catalog/products', {
      categoryId: cat.body.id,
      name: 'Paket Kopi Teh',
      type: 'bundle',
      sellingPrice: 20_000,
    }).expect(201);
    await put(s.auth, `/catalog/products/${paket.body.id}/bundle-items`, {
      items: [{ productId: kopi.body.id }, { productId: teh.body.id }],
    }).expect(200);
    r = await get(s.auth, '/restaurant/setup').expect(200);
    expect(r.body).toMatchObject({
      visible: false,
      complete: true,
      doneCount: 5,
    });

    // Another store's progress is its own; a cashier does not read the card.
    const b = await createStore();
    await put(b.auth, '/restaurant/settings', { enabled: true }).expect(200);
    expect(
      (await get(b.auth, '/restaurant/setup').expect(200)).body.doneCount,
    ).toBe(0);
    await get(c.auth, '/restaurant/setup').expect(403);
  });
});
