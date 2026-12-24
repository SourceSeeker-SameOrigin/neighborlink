// Reproduce P52's visible A -> B session race with actual page code.
// All users, visits, and API responses are synthetic and intercepted.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const first = { _id: 'provider-a', roles: ['resident'], communityId: 'community-a' };
const second = { _id: 'provider-b', roles: ['resident'], communityId: 'community-a' };
const visits = { list: [{ _id: 'visit-a', status: 'pending' }], status: 'in_service', entryMode: 'password' };

async function run(phase) {
  let resolveSession, resolveVisits;
  const env = runtime((name, action) => {
    assert.equal(name + '.' + action, 'pet.listVisits');
    if (phase === 'late-list') return new Promise(resolve => { resolveVisits = resolve; });
    return visits;
  });
  env.app.globalData.user = phase === 'first-session' ? null : first;
  env.app.globalData.provider = { _id: 'approved-provider-a', status: 'approved', communityId: 'community-a' };
  env.app.ensureSession = phase === 'first-session'
    ? () => new Promise(resolve => { resolveSession = resolve; }) : async () => first;
  const page = env.instance('miniprogram/pet/work.js');
  page.onLoad({ id: 'order-a' });
  const pending = page.onShow();
  if (phase === 'first-session') {
    env.app.globalData.user = second;
    resolveSession(first);
  } else if (phase === 'late-list') {
    for (let i = 0; i < 30 && !resolveVisits; i++) await Promise.resolve();
    assert.equal(typeof resolveVisits, 'function');
    env.app.globalData.user = second;
    resolveVisits(visits);
  }
  await pending;
  const observed = { phase, loading: page.data.loading, error: page.data.error,
    list: page.data.visits.length, requests: env.requests.map(args => args[0] + '.' + args[1]) };
  observed.desired = phase === 'normal'
    ? !observed.loading && !observed.error && observed.list === 1 && observed.requests.length === 1
    : !observed.loading && observed.list === 0 && /身份.*变化|登录.*变化/.test(observed.error) &&
      observed.requests.length === (phase === 'first-session' ? 0 : 1);
  page.onHide();
  return observed;
}

async function runRevokedAfterLoad() {
  const env = runtime((name, action) => {
    assert.equal(name, 'pet');
    if (action === 'listVisits') return visits;
    if (action === 'markMissed') return {};
    throw Error('unexpected action: ' + action);
  });
  env.app.globalData.user = first;
  env.app.globalData.provider = { _id: 'approved-provider-a', status: 'approved', communityId: 'community-a' };
  env.app.ensureSession = async () => env.app.globalData.user;
  env.wx.showModal = ({ success }) => success({ confirm: true });
  const page = env.instance('miniprogram/pet/work.js');
  page.onLoad({ id: 'order-a' });
  await page.onShow();
  assert.equal(page.data.loading, false);
  assert.equal(page.data.visits.length, 1);
  env.app.globalData.provider = { ...env.app.globalData.provider, status: 'suspended' };
  await page.missed({ currentTarget: { dataset: { id: 'visit-a' } } });
  const requests = env.requests.map(args => args[0] + '.' + args[1]);
  const observed = { phase: 'suspended-missed', requests, loading: page.data.loading,
    list: page.data.visits.length, desired: !requests.includes('pet.markMissed') && page.data.visits.length === 0 };
  page.onHide();
  return observed;
}

(async () => {
  const results = [];
  for (const phase of ['normal', 'first-session', 'late-list']) results.push(await run(phase));
  results.push(await runRevokedAfterLoad());
  const failed = results.filter(result => !result.desired);
  assert.equal(results.length, 4);
  assert.equal(failed.length, 0, 'session races and qualification changes must be protected');
  console.log(JSON.stringify({ scope: 'P52 actual page; synthetic providers; no cloud calls',
    controlsPassed: 4, boundariesFailed: 0, failed }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
