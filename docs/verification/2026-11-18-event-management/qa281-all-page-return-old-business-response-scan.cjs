// Actual 69 route lifecycles, synthetic business reads only. Old response arrives after return.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const app = JSON.parse(fs.readFileSync('miniprogram/app.json', 'utf8'));
const routes = [...app.pages, ...app.subPackages.flatMap(pkg =>
  pkg.pages.map(route => pkg.root + '/' + route))];
const options = { id: 'synthetic-id', merchantId: 'synthetic-merchant',
  serviceId: 'synthetic-service', conversationId: 'synthetic-conversation' };
const nativeStubs = { setNavigationBarTitle() {}, stopPullDownRefresh() {},
  removeTabBarBadge() {}, setTabBarBadge() {} };
const tick = () => new Promise(setImmediate);

async function run(route, oldOutcome, routeOptions = options, oldPayload = { list: [], hasMore: false },
  newOutcome = 'denial', newPayload = { list: [], hasMore: false }) {
  const pending = [];
  const env = runtime(() => new Promise((resolve, reject) => pending.push({ resolve, reject })));
  env.app.globalData.user = { _id: 'synthetic-user', communityId: 'synthetic-community',
    buildingId: 'synthetic-building', buildingName: '合成楼栋', unit: '1', room: '101',
    roles: ['resident', 'admin', 'property', 'merchant', 'provider', 'station'] };
  Object.assign(env.wx, nativeStubs);
  const page = env.instance('miniprogram/' + route + '.js');
  const oldPageJobs = [];
  if (page.onLoad) oldPageJobs.push(Promise.resolve(page.onLoad(routeOptions)));
  if (page.onShow) oldPageJobs.push(Promise.resolve(page.onShow()));
  for (let i = 0; i < 6 && !pending.length; i++) await tick();
  const oldJobs = pending.splice(0);
  if (page.onHide) page.onHide();
  const newPageJob = page.onShow ? Promise.resolve(page.onShow()) : Promise.resolve();
  for (let i = 0; i < 6 && !pending.length; i++) await tick();
  let newReads = 0;
  for (let cycle = 0; cycle < 6 && pending.length; cycle++) {
    const batch = pending.splice(0);
    newReads += batch.length;
    for (const job of batch) {
      if (newOutcome === 'success') job.resolve(newPayload);
      else {
        const error = Error('合成返回后的新读取被拒');
        error.code = 'E_FORBIDDEN';
        job.reject(error);
      }
    }
    await tick();
  }
  const newSettled = await Promise.race([
    Promise.allSettled([newPageJob]).then(() => true),
    new Promise(resolve => setTimeout(() => resolve(false), 100))
  ]);
  const errorBeforeOld = page.data.error || '';
  const messagesBeforeOld = Array.isArray(page.data.messages) ? page.data.messages.length : null;
  const readyBeforeOld = page.data.ready;
  let writes = 0;
  const originalSetData = page.setData;
  page.setData = function(patch) { writes++; originalSetData.call(this, patch); };
  const navigation = env.navigation.length;
  const requests = env.requests.length;
  for (const job of oldJobs) {
    if (oldOutcome === 'success') job.resolve(oldPayload);
    else job.reject(Error('合成返回前的旧读取被拒'));
  }
  await tick();
  const settled = await Promise.race([
    Promise.allSettled(oldPageJobs).then(result => ({ done: true, result })),
    new Promise(resolve => setTimeout(() => resolve({ done: false, result: [] }), 100))
  ]);
  const rejected = settled.result.filter(result => result.status === 'rejected').map(result => String(result.reason));
  const writesAfterOld = writes;
  const errorAfterOld = page.data.error || '';
  const messagesAfterOld = Array.isArray(page.data.messages) ? page.data.messages.length : null;
  const readyAfterOld = page.data.ready;
  const loadingAfterOld = page.data.loading;
  if (page.onHide) page.onHide();
  return { route, oldOutcome, oldReads: oldJobs.length, newReads,
    writes: writesAfterOld, navigation: env.navigation.length - navigation, extraRequests: env.requests.length - requests,
    stuck: !settled.done || !newSettled, rejected,
    errorBeforeOld, errorAfterOld, messagesBeforeOld, messagesAfterOld,
    readyBeforeOld, readyAfterOld, loadingAfterOld };
}

(async () => {
  const results = await Promise.all(routes.flatMap(route =>
    ['success', 'denial'].map(outcome => run(route, outcome))));
  assert.equal(results.length, 138);
  const compared = results.filter(row => row.oldReads && row.newReads);
  const affected = compared.filter(row => row.writes || row.navigation || row.extraRequests || row.stuck || row.rejected.length);
  assert.equal(compared.length, 122);
  assert.deepEqual(affected.map(row => row.route + ':' + row.oldOutcome), ['chat/room/room:success']);
  assert.equal(affected[0].messagesAfterOld, 0, 'old chat response does not expose messages');
  assert.notEqual(affected[0].errorBeforeOld, affected[0].errorAfterOld, 'old chat response overwrites current error');
  const oldOpen = await run('chat/room/room', 'success', { orderId: 'synthetic-order' },
    { conversationId: 'synthetic-conversation' });
  assert.equal(oldOpen.oldReads, 1);
  assert.equal(oldOpen.newReads, 1);
  assert.notEqual(oldOpen.errorBeforeOld, oldOpen.errorAfterOld,
    'old chat.open response also overwrites current error after return');
  const chatSuccess = await run('chat/room/room', 'success', options,
    { list: [{ _id: 'old-message', createdAt: '2026-11-29T00:00:00Z' }], unread: 0,
      firstId: 'old-message', lastId: 'old-message', readOnly: false },
    'success', { list: [{ _id: 'new-message', createdAt: '2026-11-29T00:01:00Z' }],
      unread: 0, firstId: 'new-message', lastId: 'new-message', readOnly: false });
  assert.equal(chatSuccess.messagesBeforeOld, 1, 'new chat read displays its message');
  assert.equal(chatSuccess.readyBeforeOld, true);
  assert.equal(chatSuccess.messagesAfterOld, 0, 'old chat result clears the new message');
  assert.equal(chatSuccess.readyAfterOld, false);
  const skippedRoutes = [...new Set(results.filter(row => !row.oldReads || !row.newReads).map(row => row.route))];
  assert.equal(skippedRoutes.length, 8);
  console.log(JSON.stringify({ pages: routes.length, compared: compared.length,
    skippedRoutes, affected, oldOpen, chatSuccess }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
