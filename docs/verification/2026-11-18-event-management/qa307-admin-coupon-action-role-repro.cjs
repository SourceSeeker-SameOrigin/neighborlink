// Actual P28 page; synthetic template and delayed status write, no cloud writes.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const template = { _id: 'synthetic-template', name: '合成样券', kind: 'amount_off',
  issueMode: 'claim', services: ['all'], communityIds: 'all', status: 'active' };
const user = id => ({ _id: id, roles: ['admin'], communityId: 'synthetic-community' });
const tick = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

async function run(phase) {
  let release;
  const env = runtime((name, action) => {
    assert.equal(name, 'coupon');
    if (action === 'adminTemplates') return { list: [template] };
    if (action === 'saveTemplate') return new Promise(resolve => { release = () => resolve({}); });
    throw Error(`unexpected ${action}`);
  });
  env.app.globalData.user = user('a');
  const page = env.instance('miniprogram/admin/coupons/coupons.js');
  await page.load();
  assert.equal(page.data.rows.length, 1);
  const pending = page.toggleStatus({ currentTarget: { dataset: { index: 0 } } });
  await tick();
  assert.equal(typeof release, 'function');
  if (phase === 'changed') env.app.globalData.user = user('b');
  if (phase === 'hidden') page.onHide();
  release();
  await pending;
  if (phase === 'hidden') {
    await page.onShow();
    assert.equal(page.data.saving, false);
    const retry = page.toggleStatus({ currentTarget: { dataset: { index: 0 } } });
    await tick();
    release();
    await retry;
  }
  return { phase, rows: page.data.rows.length, saving: page.data.saving,
    error: page.data.error, writes: env.requests.filter(item => item[1] === 'saveTemplate').length };
}

(async () => {
  const results = [await run('normal'), await run('hidden'), await run('changed')];
  assert.equal(results[0].saving, false);
  assert.equal(results[1].rows, 1);
  assert.equal(results[1].saving, false);
  assert.equal(results[1].writes, 2);
  assert.equal(results[2].rows, 0);
  assert.equal(results[2].saving, false);
  assert.match(results[2].error, /身份已变化/);
  console.log(JSON.stringify({ scope: 'P28 actual page; delayed synthetic write; no cloud records',
    controlsPassed: 2, staleBoundaries: 1, results }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
