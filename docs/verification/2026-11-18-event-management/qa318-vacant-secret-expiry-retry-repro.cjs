// Run the actual timer entry with isolated dependencies. No cloud calls or real secrets.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const card = { _id: 'synthetic-vacant-card', status: 'active', serviceCode: 'vacant', endAt: new Date('2020-01-01') };
let secretExists = true;
let deleteAttempts = 0;
const command = { in: value => value, lte: value => value, gt: value => value, gte: value => ({ and: () => value }), lt: value => value, neq: value => value };
const collection = name => ({
  where: () => ({ update: async () => {
    if (name === 'memberships' && card.status === 'active') {
      card.status = 'expired';
      return { stats: { updated: 1 } };
    }
    return { stats: { updated: 0 } };
  } }),
  doc: () => ({ remove: async () => {
    if (name !== 'secrets') throw Error('unexpected remove');
    deleteAttempts++;
    if (deleteAttempts === 1) throw Object.assign(Error('synthetic transient failure'), { code: 'E_TRANSIENT' });
    secretExists = false;
    return { stats: { removed: 1 } };
  } })
});
const server = {
  db: { collection }, command,
  config: async () => ({ payTimeoutMinutes: 15, acceptAlertMinutes: 15, autoConfirmHours: 24 }),
  all: async (name, filter) => name === 'memberships' && filter.status === 'active' && card.status === 'active' ? [card] : []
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
  const second = await sandbox.exports.main(event);
  assert.equal(first.data.expireVacantSecrets.failed, 1);
  assert.equal(second.data.expireVacantSecrets.removed, 0);
  assert.equal(deleteAttempts, 1);
  assert.equal(card.status, 'expired');
  assert.equal(secretExists, true);
  card.status = 'active'; // Separate healthy-path control with a fresh eligible synthetic card state.
  const healthy = await sandbox.exports.main(event);
  assert.equal(healthy.data.expireVacantSecrets.removed, 1);
  assert.equal(secretExists, false);
  process.stdout.write(JSON.stringify({ scope: 'isolated actual timer entry', firstDeleteFailed: true,
    secondRunDeleteAttempts: 0, secretRemainedAfterRetry: true, healthyControlRemoved: healthy.data.expireVacantSecrets.removed }) + '\n');
})().catch(error => { console.error(error); process.exitCode = 1; });
