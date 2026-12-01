import { NotFoundException } from '@nestjs/common';
import { OnlinePaymentsController } from './online-payments.controller';
import type { MerchantAccount, PaymentsClient } from './payments.client';
import type { PaymentSync } from './payment-sync.service';
import type { PosSession } from '../tenancy/session';

const account = (): MerchantAccount => ({
  provider: 'fake',
  mode: 'fake',
  status: 'active',
  statusReason: null,
  verification: 'hosted',
  profile: { businessType: null, businessName: null, email: null, phone: null },
  termsAcceptedAt: null,
  submittedAt: null,
  methods: [
    { method: 'fake_qris', enabled: true, chargeable: true, banks: [] },
    { method: 'fake_checkout', enabled: true, chargeable: true, banks: [] },
    { method: 'qris', enabled: true, chargeable: true, banks: [] },
  ],
  lastSyncedAt: null,
  updatedAt: null,
});

const session = { tenantId: 't1', actorId: 'a1' } as PosSession;

function controller(onlineEnabled: boolean) {
  const setMerchantMethod = jest.fn(() => Promise.resolve(account()));
  const client = {
    enabled: true,
    merchantAccounts: () =>
      Promise.resolve({ mode: 'fake', accounts: [account()] }),
    setMerchantMethod,
  } as unknown as PaymentsClient;
  const payments = { onlineEnabled } as PaymentSync;
  return {
    c: new OnlinePaymentsController(client, payments),
    setMerchantMethod,
  };
}

describe('test payment methods (fake gateway) are for development only', () => {
  it('outside development they are left out of the till list and the settings page, and cannot be switched', async () => {
    const { c, setMerchantMethod } = controller(false);
    expect((await c.methods(session)).methods).toEqual(['qris']);
    const listed = await c.list(session);
    expect(listed.accounts[0].methods.map((m) => m.method)).toEqual(['qris']);
    await expect(
      c.setMethod(session, 'fake', 'fake_checkout', { enabled: true }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(setMerchantMethod).not.toHaveBeenCalled();
    const real = await c.setMethod(session, 'fake', 'qris', { enabled: true });
    expect(real.methods.map((m) => m.method)).toEqual(['qris']);
  });

  it('in development they are listed and switched as usual', async () => {
    const { c, setMerchantMethod } = controller(true);
    expect((await c.methods(session)).methods).toEqual([
      'fake_qris',
      'fake_checkout',
      'qris',
    ]);
    await c.setMethod(session, 'fake', 'fake_checkout', { enabled: false });
    expect(setMerchantMethod).toHaveBeenCalledTimes(1);
  });
});
