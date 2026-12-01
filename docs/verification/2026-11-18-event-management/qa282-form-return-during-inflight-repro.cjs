// Actual form pages when hidden and shown again while the first read is unresolved.
// Synthetic identity and catalog data only; no cloud or business writes.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');
const tick = () => new Promise(setImmediate);

async function check(route, options, expectedAction, payload, outcome) {
  const pending = [];
  const env = runtime((name, action) => action === 'myStatus' ? { provider: null }
    : new Promise((resolve, reject) => pending.push({ name, action, resolve, reject })));
  env.app.globalData.user = { _id: 'resident-a', roles: ['resident'], communityId: 'community-a' };
  const page = env.instance('miniprogram/' + route + '.js');
  const jobs = [];
  if (page.onLoad) jobs.push(Promise.resolve(page.onLoad(options)));
  if (page.onShow) jobs.push(Promise.resolve(page.onShow()));
  for (let i = 0; i < 6 && !pending.length; i++) await tick();
  assert.equal(pending.length, 1, route + ' starts one business read');
  assert.equal(pending[0].name + '.' + pending[0].action, expectedAction);
  if (page.onHide) page.onHide();
  if (page.onShow) jobs.push(Promise.resolve(page.onShow()));
  await tick();
  const afterReturnRequests = env.requests.length;
  const initialRead = pending.shift();
  const currentRead = pending.shift();
  assert(currentRead, route + ' starts a new read on return');
  if (outcome === 'denial') initialRead.reject(Error('合成返回前的旧目录读取被拒'));
  else initialRead.resolve(payload);
  currentRead.resolve(payload);
  await Promise.allSettled(jobs);
  for (let i = 0; i < 6; i++) await tick();
  const result = { route, outcome, afterReturnRequests, finalRequests: env.requests.length,
    loading: page.data.loading, ready: page.data.ready, error: page.data.error || '',
    loadError: page.data.loadError || false };
  if (page.onHide) page.onHide();
  return result;
}

Promise.all(['success', 'denial'].map(outcome => Promise.all([
  check('provider/apply/apply', {}, 'catalog.listCommunities', { list: [], hasMore: false }, outcome),
  check('idle/create/create', {}, 'catalog.getCommunity',
    { enabledFeatures: { idle: true, federation: false, idleEscrow: false } }, outcome),
  check('board/create/create', { type: 'ask' }, 'catalog.getCommunity',
    { enabledFeatures: { board: true, federation: false, travelCarry: false }, dutyWindows: [] }, outcome)
]))).then(groups => {
  const results = groups.flat();
  for (const row of results) {
    assert.equal(row.afterReturnRequests, 2, row.route + ': fresh read on return');
    assert.equal(row.loading, false);
    assert.equal(row.ready, true);
    assert.equal(row.error, '');
  }
  const boardSuccess = results.find(row => row.route === 'board/create/create' && row.outcome === 'success');
  assert.equal(boardSuccess.loading, false);
  assert.equal(boardSuccess.ready, true, 'board accepts the first visit catalog after return');
  const boardDenial = results.find(row => row.route === 'board/create/create' && row.outcome === 'denial');
  assert.equal(boardDenial.error, '');
  console.log(JSON.stringify({ results,
    realCloudCalls: 0, realSubmissions: 0 }, null, 2));
}).catch(error => { console.error(error.stack); process.exitCode = 1; });
