// Actual P32 export flow with synthetic admin data and intercepted document APIs.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
const admin = roles => ({ _id: 'synthetic-admin', communityId: 'synthetic-community', roles });
const tick = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

async function run(change) {
  const pending = deferred();
  let exportCalls = 0, downloads = 0, opened = 0;
  let downloadResult;
  const env = runtime((name, action) => {
    if (name === 'catalog' && action === 'listCommunities')
      return { list: [{ _id: 'synthetic-community', name: '合成小区' }], hasMore: false };
    if (name === 'admin' && action === 'listProviders') return { list: [], hasMore: false };
    if (name === 'merchant' && action === 'adminList') return { list: [], hasMore: false };
    if (name === 'catalog' && action === 'getCommunity') return { _id: 'synthetic-community', stations: [] };
    if (name === 'admin' && action === 'exportSubsidyOrders') { exportCalls++; return pending.promise; }
    throw Error(`unexpected ${name}.${action}`);
  });
  env.app.globalData.user = admin(['admin']);
  env.wx.downloadFile = options => {
    downloads++;
    if (change === 'role-during-download') downloadResult = options;
    else options.success({ statusCode: 200, tempFilePath: '/tmp/synthetic.csv' });
  };
  env.wx.openDocument = () => { opened++; };
  const page = env.instance('miniprogram/admin/exports/exports.js');
  page.onLoad({ type: 'subsidy' });
  await page.onShow();
  assert.equal(page.data.ready, true);
  assert.equal(page.data.typeIndex, 1);
  const exporting = page.exportData();
  await tick();
  assert.equal(exportCalls, 1);
  if (change === 'role') env.app.globalData.user = admin(['resident']);
  if (change === 'hide') page.onHide();
  pending.resolve({ tempFileURL: 'https://example.invalid/synthetic.csv' });
  if (change === 'role-during-download') {
    await tick();
    assert.equal(downloads, 1);
    env.app.globalData.user = admin(['resident']);
    downloadResult.success({ statusCode: 200, tempFilePath: '/tmp/synthetic.csv' });
  }
  await exporting;
  return { change, exportCalls, downloads, opened };
}

(async () => {
  const cases = [];
  for (const change of ['none', 'hide', 'role', 'role-during-download']) cases.push(await run(change));
  assert.deepEqual(cases.map(item => [item.downloads, item.opened]), [[1, 1], [0, 0], [0, 0], [1, 0]]);
  console.log(JSON.stringify({ scope: 'P32 actual page; synthetic role change during export; no cloud files or document opened', cases }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
