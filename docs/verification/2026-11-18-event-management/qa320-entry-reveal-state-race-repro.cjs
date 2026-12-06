// Verify actual reveal entries when synthetic records change between initial checks and secret read.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { fixture } = require('../2026-11-09-remediation/cloud-fixture.cjs');
const { encryptSecret } = require('../../../cloudfunctions/_shared/crypto');
const { ymd } = require('../../../cloudfunctions/_shared/time');

const cases = [
  ['pet', 'normal'], ['pet', 'order-done'], ['pet', 'visit-done'], ['pet', 'provider-suspended'],
  ['pet', 'reassigned'], ['pet', 'wrong-date'],
  ['vacant', 'normal'], ['vacant', 'membership-expired'], ['vacant', 'order-done'],
  ['vacant', 'provider-suspended'], ['vacant', 'reassigned'], ['vacant', 'wrong-date']
];
async function run(kind, change) {
  const key = crypto.randomBytes(32).toString('hex');
  const pet = kind === 'pet';
  const today = ymd(new Date());
  const db = fixture({ allowWrites: true, paymentEnv: { SECRET_KEY: key }, records: {
    users: [{ _id: 'worker', openid: 'worker', roles: ['resident', 'provider'], communityId: 'community-a' }],
    providers: [{ _id: 'provider-a', openid: 'worker', status: 'approved', level: 2, communityId: 'community-a' }],
    config: [{ _id: 'global', features: { pet: true, vacantHome: true } }],
    communities: [{ _id: 'community-a', status: 'active', features: { pet: true, vacantHome: true } }],
    orders: [{ _id: 'order-a', serviceCode: kind, communityId: 'community-a', status: 'in_service',
      providerId: 'provider-a', providerOpenid: 'worker', membershipId: 'card-a',
      slot: { date: today }, detail: { entry: 'password' } }],
    memberships: [{ _id: 'card-a', serviceCode: 'vacant', status: 'active', endAt: new Date(Date.now() + 86400000) }],
    visits: [{ _id: 'visit-a', parentOrderId: 'order-a', date: today, status: 'pending' }],
    secrets: [{ _id: pet ? 's_order-a' : 's_card-a', orderId: pet ? 'order-a' : 'card-a',
      ...encryptSecret('synthetic-entry-only', key) }],
    auditLogs: []
  } });
  let intercepted = false;
  const originalCollection = db.db.collection;
  db.db.collection = name => {
    const collection = originalCollection(name);
    if (name !== 'secrets') return collection;
    const originalWhere = collection.where;
    collection.where = filter => {
      const query = originalWhere(filter);
      const originalGet = query.get;
      query.get = async () => {
        if (!intercepted) {
          intercepted = true;
          if (change === 'order-done') db.data.orders[0].status = 'delivered';
          if (change === 'visit-done') db.data.visits[0].status = 'done';
          if (change === 'membership-expired') db.data.memberships[0].status = 'expired';
          if (change === 'provider-suspended') db.data.providers[0].status = 'suspended';
          if (change === 'reassigned') db.data.orders[0].providerId = 'provider-b';
          if (change === 'wrong-date') {
            if (pet) db.data.visits[0].date = '2020-01-01';
            else db.data.orders[0].slot.date = '2020-01-01';
          }
        }
        return originalGet.call(query);
      };
      return query;
    };
    return collection;
  };
  db.setActor('worker');
  const result = await db.call(kind, 'revealEntry', { orderId: 'order-a', visitId: 'visit-a' });
  assert.equal(intercepted, true, `${kind}/${change}: secret read not reached`);
  const allowed = change === 'normal';
  assert.equal(result.ok, allowed, `${kind}/${change}`);
  assert.equal(result.data?.entry, allowed ? 'synthetic-entry-only' : undefined, `${kind}/${change}`);
  assert.equal(db.data.auditLogs.length, allowed ? 1 : 0, `${kind}/${change}: audit count`);
  return { kind, change, allowed, code: result.ok ? 'OK' : result.code, auditCount: db.data.auditLogs.length };
}
Promise.all(cases.map(([kind, change]) => run(kind, change))).then(results => {
  process.stdout.write(JSON.stringify({ scope: 'actual cloud entries; synthetic mid-request state change',
    passed: results.length, total: cases.length, results, realCloudCalls: 0 }) + '\n');
}).catch(error => { console.error(error.stack); process.exitCode = 1; });
