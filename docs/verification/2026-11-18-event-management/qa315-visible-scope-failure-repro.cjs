// Actual page code with synthetic identity and cloud responses; no network or business writes.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');
const tick = () => new Promise(setImmediate);

async function staleFailure(route, options, changeScope, expectedAction) {
  const pending = [];
  const env = runtime((name, action) => new Promise((resolve, reject) =>
    pending.push({ name, action, resolve, reject })), { realApi: true });
  env.app.globalData.user = { _id: 'resident-a', communityId: 'community-a', roles: ['resident', 'provider'] };
  env.app.globalData.provider = { _id: 'provider-a', status: 'approved', communityId: 'community-a' };
  const page = env.instance('miniprogram/' + route + '.js');
  page.onLoad(options);
  const started = page.onShow();
  for (let i = 0; i < 6; i++) await tick();
  assert.equal(pending[0]?.action, expectedAction);
  changeScope(env);
  const error = new Error('OLD_SCOPE_ERROR');
  error.code = 'E_FORBIDDEN';
  pending[0].reject(error);
  await started;
  for (let i = 0; i < 6; i++) await tick();
  assert.equal(page.data.loading, false);
  assert.equal(page.data.ready ?? page.data.taskReady, false);
  assert.equal(JSON.stringify(page.data).includes('OLD_SCOPE_ERROR'), false);
  assert.match(page.data.error, /变化/);
  assert.equal(env.navigation.length, 0);
  assert.equal(env.requests.length, 1);
  return { route, error: page.data.error, loading: page.data.loading, requests: env.requests.length };
}

Promise.all([
  staleFailure('chat/room/room', { conversationId: 'conversation-a' },
    env => { env.app.globalData.user = { ...env.app.globalData.user, communityId: 'community-b' }; }, 'pull'),
  staleFailure('provider/task/task', { id: 'order-a' },
    env => { env.app.globalData.provider = { ...env.app.globalData.provider, status: 'suspended' }; }, 'detail')
]).then(rows => console.log(JSON.stringify({ cases: rows.length, rows }, null, 2)))
  .catch(error => { console.error(error.stack); process.exitCode = 1; });
