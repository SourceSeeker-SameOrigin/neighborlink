// Actual approval, login, and workbench page with synthetic records; no cloud access.
const assert = require('node:assert/strict');
const { fixture } = require('../2026-11-09-remediation/cloud-fixture.cjs');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

async function run() {
  const db = fixture({ allowWrites: true, records: {
    users: [
      { _id: 'admin', openid: 'admin', roles: ['admin'], communityId: 'c' },
      { _id: 'worker', openid: 'worker', roles: ['resident'], communityId: 'c' }
    ],
    providers: [{ _id: 'provider-worker', openid: 'worker', userId: 'worker', status: 'pending',
      level: 1, communityId: 'c', kycFileIds: [], certs: [], onDuty: false, stats: {} }]
  } });
  db.setActor('admin');
  const reviewed = await db.call('admin', 'reviewProvider', { providerId: 'provider-worker', approved: true, level: 2 });
  assert.equal(reviewed.ok, true, 'admin approval control');
  assert.equal(db.data.providers[0].status, 'approved');
  db.setActor('worker');
  const login = await db.call('user', 'login');
  assert.equal(login.ok, true, 'approved provider can log in');
  assert.equal(login.data.provider.status, 'approved');
  assert.deepEqual(Array.from(login.data.profile.roles), ['resident'], 'approval did not add a provider role');
  const serverStatus = await db.call('provider', 'myStatus');
  assert.equal(serverStatus.ok, true, 'service status endpoint accepts approved provider with resident role');
  assert.equal(serverStatus.data.provider.status, 'approved');
  const serverTasks = await db.call('provider', 'myTasks');
  assert.equal(serverTasks.ok, true, 'service task endpoint accepts approved provider with resident role');
  const calls = [];
  const env = runtime((name, action) => {
    calls.push(name + '.' + action);
    if (action === 'myStatus') return { provider: login.data.provider, todayIncome: 0, todayCount: 0 };
    if (action === 'myTasks' || action === 'hall') return { list: [], hasMore: false };
    if (name === 'order' && action === 'detail') return { _id: 'synthetic-order', status: 'accepted',
      serviceCode: 'garbage', detail: {}, pricing: { goodsCap: 0 }, slot: {}, canShareLocation: false };
    if (name === 'provider' && action === 'earnings') return { list: [], hasMore: false, pending: 0,
      settled: 0, available: 0, canWithdraw: false, payoutEnabled: false };
    if (name === 'payout' && action === 'list') return { list: [], hasMore: false };
    throw Error('unexpected API call: ' + name + '.' + action);
  });
  env.app.globalData.user = login.data.profile;
  env.app.globalData.provider = login.data.provider;
  const pages = [];
  for (const route of ['workbench/workbench', 'hall/hall', 'task/task', 'earnings/earnings']) {
    const page = env.instance('miniprogram/provider/' + route + '.js');
    if (route === 'task/task') page.onLoad({ id: 'synthetic-order' });
    await page.onShow();
    const ready = route === 'task/task' ? page.data.taskReady : page.data.ready;
    assert.equal(ready, true, route + ' should accept approved provider profile');
    assert.equal(page.data.error, '', route + ' should load without error');
    pages.push({ route, ready, error: page.data.error });
    page.onHide();
  }
  assert.ok(calls.includes('provider.myStatus'), 'approved provider reaches business read');
  console.log(JSON.stringify({ scope: 'actual admin review, user login, workbench page; synthetic records',
    approved: db.data.providers[0].status, loginRoles: login.data.profile.roles,
    serverStatus: serverStatus.data.provider.status, serverTasks: serverTasks.data.list.length,
    pages, businessRequests: calls,
    realCloudCalls: 0 }, null, 2));
}
run().catch(error => { console.error(error.stack); process.exitCode = 1; });
