// Exercise the actual timer entry against an isolated in-memory database. No cloud calls.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const past = new Date('2020-01-01');
const future = new Date('2099-01-01');
const cards = [
  { _id: 'vacant-expired', status: 'active', serviceCode: 'vacant', endAt: past },
  { _id: 'ordinary-expired', status: 'active', serviceCode: 'trash', endAt: past },
  { _id: 'vacant-future', status: 'active', serviceCode: 'vacant', endAt: future }
];
const secrets = new Set(['s_vacant-expired', 's_vacant-future']);
let deleteAttempts = 0;
let failClearOnce = true;
const command = {
  in: values => ({ op: 'in', values }), neq: value => ({ op: 'neq', value }),
  lte: value => ({ op: 'lte', value }), gt: value => ({ op: 'gt', value }),
  gte: value => ({ and: () => ({ op: 'gte', value }) }), lt: value => ({ op: 'lt', value })
};
function matches(row, filter) {
  return Object.entries(filter).every(([field, wanted]) => {
    const value = row[field];
    if (!wanted || typeof wanted !== 'object' || !wanted.op) return value === wanted;
    if (wanted.op === 'in') return wanted.values.includes(value);
    if (wanted.op === 'neq') return value !== wanted.value;
    if (wanted.op === 'lte') return value <= wanted.value;
    if (wanted.op === 'gt') return value > wanted.value;
    return false;
  });
}
const db = { collection(name) {
  return {
    where(filter) { return { async update({ data }) {
      if (name !== 'memberships') return { stats: { updated: 0 } };
      if (data.secretCleanupPending === false && failClearOnce) {
        failClearOnce = false;
        throw Object.assign(Error('synthetic marker failure'), { code: 'E_TRANSIENT' });
      }
      const found = cards.filter(card => matches(card, filter));
      found.forEach(card => Object.assign(card, data));
      return { stats: { updated: found.length } };
    } }; },
    doc(id) { return { async remove() {
      assert.equal(name, 'secrets');
      deleteAttempts++;
      if (deleteAttempts === 1) throw Object.assign(Error('synthetic delete failure'), { code: 'E_TRANSIENT' });
      return { stats: { removed: Number(secrets.delete(id)) } };
    } }; }
  };
} };
const server = {
  db, command,
  config: async () => ({ payTimeoutMinutes: 15, acceptAlertMinutes: 15, autoConfirmHours: 24 }),
  all: async (name, filter) => name === 'memberships' ? cards.filter(card => matches(card, filter)) : []
};
const cloud = { DYNAMIC_CURRENT_ENV: 'synthetic', init() {}, getWXContext: () => ({ OPENID: '' }) };
const modules = {
  'wx-server-sdk': cloud,
  './lib/shared/server': { createServer: () => server },
  './lib/shared/payFlow': { createPayFlow: () => ({}) },
  './lib/shared/ledgerFlow': { createLedgerFlow: () => ({}) },
  './lib/shared/validate': { ensure: (condition, message) => { if (!condition) throw Error(message); }, integer: value => value },
  './lib/shared/membershipFlow': { createMembershipTasks: () => ({ generate: async () => false }) },
  './lib/shared/eventCancellation': { createEventCancellationWorker: () => ({ run: async () => {} }) },
  './lib/shared/notify': { createNotifier: () => ({}) },
  './lib/shared/payoutFlow': { createPayoutFlow: () => ({ runPending: async () => ({}) }) }
};
const source = fs.readFileSync(path.resolve(__dirname, '../../../cloudfunctions/timer/index.js'), 'utf8');
const sandbox = { exports: {}, require: name => { assert.ok(name in modules, `unexpected require: ${name}`); return modules[name]; }, console: { error() {} }, Date };
vm.runInNewContext(source, sandbox, { filename: 'cloudfunctions/timer/index.js' });

(async () => {
  const event = { Type: 'Timer', TriggerName: 'every5min' };
  const first = await sandbox.exports.main(event);
  assert.equal(first.data.expireMemberships.stats.updated, 2);
  assert.equal(first.data.expireVacantSecrets.failed, 1);
  assert.equal(cards[0].status, 'expired');
  assert.equal(cards[0].secretCleanupPending, true);
  assert.equal(cards[1].status, 'expired');
  assert.equal(cards[2].status, 'active');
  assert.equal(secrets.has('s_vacant-expired'), true);
  const second = await sandbox.exports.main(event);
  assert.equal(second.data.expireVacantSecrets.removed, 1);
  assert.equal(second.data.expireVacantSecrets.failed, 1); // Marker clear failed; retry stays queued.
  assert.equal(secrets.has('s_vacant-expired'), false);
  assert.equal(cards[0].secretCleanupPending, true);
  const third = await sandbox.exports.main(event);
  assert.equal(third.data.expireVacantSecrets.failed, 0);
  assert.equal(cards[0].secretCleanupPending, false);
  const fourth = await sandbox.exports.main(event);
  assert.equal(fourth.data.expireVacantSecrets.removed, 0);
  assert.equal(deleteAttempts, 3);
  assert.equal(secrets.has('s_vacant-future'), true);
  process.stdout.write(JSON.stringify({ scope: 'isolated actual timer entry', runs: 4, deleteAttempts,
    firstDeleteFailed: true, secondRemoved: 1, markerFailureRetried: true,
    ordinaryExpired: true, futureVacantUntouched: true, realCloudCalls: 0 }) + '\n');
})().catch(error => { console.error(error); process.exitCode = 1; });
