// Reproduce a state change between authorization reads and secret read using actual cloud entries.
// All identities, passwords, records and database operations are local and synthetic.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { fixture } = require('../2026-11-09-remediation/cloud-fixture.cjs');
const { encryptSecret } = require('../../../cloudfunctions/_shared/crypto');
const { ymd } = require('../../../cloudfunctions/_shared/time');

async function run(kind) {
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
  let changed = false;
  const originalCollection = db.db.collection;
  db.db.collection = name => {
    const collection = originalCollection(name);
    if (name !== 'secrets') return collection;
    const originalWhere = collection.where;
    collection.where = filter => {
      const query = originalWhere(filter);
      const originalGet = query.get;
      query.get = async () => {
        if (!changed) {
          changed = true;
          if (pet) db.data.orders[0].status = 'delivered';
          else db.data.memberships[0].status = 'expired';
        }
        return originalGet.call(query);
      };
      return query;
    };
    return collection;
  };
  db.setActor('worker');
  const result = await db.call(kind, 'revealEntry', { orderId: 'order-a', visitId: 'visit-a' });
  assert.equal(changed, true);
  assert.equal(result.ok, true, `${kind}: current code still returns the credential after state changed`);
  assert.equal(result.data?.entry, 'synthetic-entry-only');
  assert.equal(db.data.auditLogs.length, 1);
  return { kind, stateAtResponse: pet ? db.data.orders[0].status : db.data.memberships[0].status,
    returnedCredential: true, auditCount: db.data.auditLogs.length };
}

Promise.all(['pet', 'vacant'].map(run)).then(results => {
  process.stdout.write(JSON.stringify({ scope: 'actual cloud entry code; synthetic mid-request state change',
    results, realCloudCalls: 0 }) + '\n');
}).catch(error => { console.error(error.stack); process.exitCode = 1; });
