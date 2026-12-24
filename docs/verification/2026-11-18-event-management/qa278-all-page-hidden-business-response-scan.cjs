// Actual 69 route lifecycles; business calls resolve or reject after hide/unload. Synthetic only.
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

async function run(route, phase, outcome) {
  const pending = [];
  const env = runtime(() => new Promise((resolve, reject) => pending.push({ resolve, reject })));
  env.app.globalData.user = { _id: 'synthetic-user', communityId: 'synthetic-community',
    buildingId: 'synthetic-building', buildingName: '合成楼栋', unit: '1', room: '101',
    roles: ['resident', 'admin', 'property', 'merchant', 'provider', 'station'] };
  env.app.globalData.provider = { _id: 'synthetic-provider', status: 'approved', communityId: 'synthetic-community' };
  Object.assign(env.wx, nativeStubs);
  const page = env.instance('miniprogram/' + route + '.js');
  const jobs = [];
  if (page.onLoad) jobs.push(Promise.resolve(page.onLoad(options)));
  if (page.onShow) jobs.push(Promise.resolve(page.onShow()));
  await tick();
  const started = env.requests.length;
  if (page[phase]) page[phase]();
  let writes = 0;
  const originalSetData = page.setData;
  page.setData = function(patch) { writes++; originalSetData.call(this, patch); };
  const navigation = env.navigation.length;
  for (let cycle = 0; cycle < 6 && pending.length; cycle++) {
    const batch = pending.splice(0);
    for (const job of batch) {
      if (outcome === 'success') job.resolve({ list: [], hasMore: false });
      else {
        const error = Error('离页后的合成业务读取被拒');
        error.code = 'E_FORBIDDEN';
        job.reject(error);
      }
    }
    await tick();
  }
  const settled = await Promise.race([
    Promise.allSettled(jobs).then(result => ({ done: true, result })),
    new Promise(resolve => setTimeout(() => resolve({ done: false, result: [] }), 100))
  ]);
  const rejected = settled.result.filter(result => result.status === 'rejected').map(result => String(result.reason));
  return { route, phase, outcome, started, writes, navigation: env.navigation.length - navigation,
    extraRequests: env.requests.length - started, stuck: !settled.done, rejected };
}

(async () => {
  const results = await Promise.all(['onHide', 'onUnload'].flatMap(phase =>
    ['denial', 'success'].flatMap(outcome => routes.map(route => run(route, phase, outcome)))));
  assert.equal(results.length, 276);
  const affected = results.filter(row => row.started && (row.writes || row.navigation || row.extraRequests || row.stuck || row.rejected.length));
  assert.deepEqual(affected, [], 'hidden or unloaded pages must ignore late business responses');
  console.log(JSON.stringify({ pages: routes.length, phases: 2, outcomes: 2,
    businessReads: results.filter(row => row.started).length,
    affected }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
