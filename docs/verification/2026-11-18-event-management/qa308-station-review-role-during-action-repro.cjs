// Actual P33 review page; delayed synthetic approval and identity change. No cloud writes.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const application = { _id: 'synthetic-application', stationName: '合成驿站' };
const admin = id => ({ _id: id, roles: ['admin'], communityId: 'synthetic-community' });
const tick = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

async function run(changed) {
  let release;
  const env = runtime((name, action) => {
    assert.equal(name, 'station');
    if (action === 'listApplications') return { list: [application], hasMore: false };
    if (action === 'reviewApplication') return new Promise(resolve => { release = () => resolve({}); });
    throw Error(`unexpected ${action}`);
  });
  env.app.globalData.user = admin('a');
  env.wx.showModal = options => options.success({ confirm: true });
  const page = env.instance('miniprogram/admin/stations/stations.js');
  await page.onShow();
  assert.equal(page.data.rows.length, 1);
  const pending = page.review({ currentTarget: { dataset: { index: 0, status: 'approved' } } });
  await tick();
  assert.equal(typeof release, 'function');
  if (changed) env.app.globalData.user = admin('b');
  release();
  await pending;
  return { phase: changed ? 'changed' : 'normal', rows: page.data.rows.length,
    busy: page.data.busy, error: page.data.error,
    writes: env.requests.filter(item => item[1] === 'reviewApplication').length };
}

(async () => {
  const results = [await run(false), await run(true)];
  assert.equal(results[0].busy, false);
  assert.equal(results[1].rows, 0);
  assert.equal(results[1].busy, false);
  console.log(JSON.stringify({ scope: 'P33 actual page; intercepted synthetic approval',
    controlsPassed: 1, staleBoundaries: 1, results }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
