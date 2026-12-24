// Actual pet.listVisits with synthetic order, provider and media. Never contacts developer cloud.
const assert = require('node:assert/strict');
const { fixture } = require('../2026-11-09-remediation/cloud-fixture.cjs');

async function check(status, actor = 'worker') {
  const file = 'cloud://synthetic/pet/order-a/visit.jpg';
  const db = fixture({ records: {
    users: [
      { _id: 'worker', openid: 'worker', roles: ['resident'], communityId: 'community-a' },
      { _id: 'owner', openid: 'owner', roles: ['resident'], communityId: 'community-a' },
      { _id: 'other', openid: 'other', roles: ['resident'], communityId: 'community-a' },
      { _id: 'admin', openid: 'admin', roles: ['admin'], communityId: 'community-a' }
    ],
    providers: [{ _id: 'provider-a', openid: 'worker', status, level: 2, communityId: 'community-a' }],
    communities: [{ _id: 'community-a', status: 'active', features: { pet: true } }],
    orders: [{ _id: 'order-a', serviceCode: 'pet', communityId: 'community-a',
      status: 'in_service', userOpenid: 'owner', providerId: 'provider-a', providerOpenid: 'worker',
      detail: { entry: 'key_handover' } }],
    visits: [{ _id: 'visit-a', parentOrderId: 'order-a', status: 'done', date: '2026-11-29',
      seq: 1, photos: [file] }]
  } });
  db.setActor(actor);
  const result = await db.call('pet', 'listVisits', { orderId: 'order-a' });
  const detail = status === 'suspended' && actor === 'worker'
    ? await db.call('order', 'detail', { orderId: 'order-a' }) : null;
  return { status, actor, ok: result.ok, code: result.code || '',
    rows: result.data?.list?.length || 0, signedUrl: Boolean(result.data?._media?.[file]?.url),
    signedCalls: db.signed.length, orderDetailCode: detail?.code || '', writes: db.writes.length };
}

(async () => {
  const approved = await check('approved');
  const suspended = await check('suspended');
  const owner = await check('suspended', 'owner');
  const admin = await check('suspended', 'admin');
  const other = await check('suspended', 'other');
  assert.equal(approved.ok, true);
  assert.equal(approved.signedUrl, true);
  assert.equal(owner.ok, true);
  assert.equal(admin.ok, true);
  assert.equal(other.ok, false);
  assert.equal(other.signedCalls, 0);
  assert.equal(suspended.ok, false, 'suspended provider cannot read assigned visits');
  assert.equal(suspended.code, 'E_FORBIDDEN');
  assert.equal(suspended.signedUrl, false, 'suspended provider cannot obtain a new photo URL');
  assert.equal(suspended.orderDetailCode, 'E_FORBIDDEN', 'ordinary order detail already rejects suspended provider');
  console.log(JSON.stringify({ scope: 'actual pet.listVisits; synthetic identities and media only',
    approved, suspended, owner, admin, other, realCloudCalls: 0 }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
