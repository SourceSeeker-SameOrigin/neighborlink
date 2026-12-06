// Actual pet/vacant cloud entries with synthetic records and an ephemeral key. No network.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { fixture } = require('../2026-11-09-remediation/cloud-fixture.cjs');
const { encryptSecret } = require('../../../cloudfunctions/_shared/crypto');
const { ymd } = require('../../../cloudfunctions/_shared/time');

const key = crypto.randomBytes(32).toString('hex');
const otherKey = crypto.randomBytes(32).toString('hex');
const today = ymd(new Date());
const secret = encryptSecret('synthetic-entry-only', key);
const activeUntil = new Date(Date.now() + 86400000);
const scenarios = [
  { name: 'pet-authorized', kind: 'pet', status: 'approved', expect: 'success' },
  { name: 'pet-suspended', kind: 'pet', status: 'suspended', expect: 'E_FORBIDDEN' },
  { name: 'pet-visit-done', kind: 'pet', status: 'approved', visitStatus: 'done', expect: 'rejected' },
  { name: 'pet-wrong-key', kind: 'pet', status: 'approved', wrongKey: true, expect: 'rejected' },
  { name: 'pet-audit-failed', kind: 'pet', status: 'approved', auditFailure: true, expect: 'rejected' },
  { name: 'vacant-authorized', kind: 'vacant', status: 'approved', expect: 'success' },
  { name: 'vacant-expired', kind: 'vacant', status: 'approved', expired: true, expect: 'E_FORBIDDEN' },
  { name: 'vacant-suspended', kind: 'vacant', status: 'suspended', expect: 'E_FORBIDDEN' },
  { name: 'vacant-wrong-key', kind: 'vacant', status: 'approved', wrongKey: true, expect: 'rejected' },
  { name: 'vacant-audit-failed', kind: 'vacant', status: 'approved', auditFailure: true, expect: 'rejected' }
];

async function run(scenario) {
  const pet = scenario.kind === 'pet';
  const db = fixture({ allowWrites: true, paymentEnv: { SECRET_KEY: scenario.wrongKey ? otherKey : key }, records: {
    users: [{ _id: 'worker', openid: 'worker', roles: ['resident', 'provider'], communityId: 'community-a' }],
    providers: [{ _id: 'provider-a', openid: 'worker', status: scenario.status, level: 2, communityId: 'community-a' }],
    config: [{ _id: 'global', features: { pet: true, vacantHome: true } }],
    communities: [{ _id: 'community-a', status: 'active', features: { pet: true, vacantHome: true } }],
    orders: [{ _id: 'order-a', serviceCode: scenario.kind, communityId: 'community-a',
      status: 'in_service', providerId: 'provider-a', providerOpenid: 'worker',
      membershipId: 'card-a', slot: { date: today }, detail: { entry: 'password' } }],
    memberships: [{ _id: 'card-a', serviceCode: 'vacant', status: 'active',
      endAt: scenario.expired ? new Date(Date.now() - 86400000) : activeUntil }],
    visits: [{ _id: 'visit-a', parentOrderId: 'order-a', date: today, status: scenario.visitStatus || 'pending' }],
    secrets: [{ _id: pet ? 's_order-a' : 's_card-a', orderId: pet ? 'order-a' : 'card-a', ...secret }],
    auditLogs: []
  } });
  if (scenario.auditFailure) {
    const originalCollection = db.db.collection;
    db.db.collection = name => {
      const collection = originalCollection(name);
      if (name === 'auditLogs') collection.add = async () => { throw Error('synthetic audit write failure'); };
      return collection;
    };
  }
  db.setActor('worker');
  const result = await db.call(scenario.kind, 'revealEntry', { orderId: 'order-a', visitId: 'visit-a' });
  const audits = db.data.auditLogs.length;
  if (scenario.expect === 'success') {
    assert.equal(result.ok, true, scenario.name);
    assert.equal(result.data?.entry, 'synthetic-entry-only', scenario.name);
    assert.equal(audits, 1, `${scenario.name}: audit required`);
  } else {
    assert.equal(result.ok, false, scenario.name);
    if (scenario.expect !== 'rejected') assert.equal(result.code, scenario.expect, scenario.name);
    assert.equal(result.data?.entry, undefined, `${scenario.name}: denied reveal must not return credential`);
    assert.equal(audits, 0, `${scenario.name}: denied reveal must not audit`);
  }
  return { name: scenario.name, passed: true, code: result.ok ? 'OK' : result.code, auditCount: audits };
}

Promise.all(scenarios.map(run)).then(results => {
  process.stdout.write(JSON.stringify({ scope: 'synthetic data and ephemeral key; actual cloud entry code',
    passed: results.length, total: scenarios.length, results, realCloudCalls: 0 }) + '\n');
}).catch(error => { console.error(error.stack); process.exitCode = 1; });
