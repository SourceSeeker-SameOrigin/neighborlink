// Actual P09 with three synthetic addresses and reversed plan responses; no cloud writes.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

function pending() {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
const tick = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const plan = id => ({ list: [{ code: 'trash_monthly', name: `合成计划 ${id}`, serviceCode: 'trash',
  payAmount: 500, price: 500 }] });

async function run(oldOutcome) {
  const old = pending(), latest = pending();
  const env = runtime((name, action, body) => {
    if (name !== 'membership') throw Error(`unexpected ${name}.${action}`);
    if (action === 'mine') return { list: [] };
    if (action === 'plans') {
      if (body.addressId === 'address-a') return plan('A');
      if (body.addressId === 'address-b') return old.promise;
      if (body.addressId === 'address-c') return latest.promise;
    }
    throw Error(`unexpected ${name}.${action} ${body?.addressId}`);
  });
  env.app.globalData.user = { _id: 'synthetic-user', communityId: 'synthetic-community',
    roles: ['resident'], addresses: ['a', 'b', 'c'].map((suffix, index) => ({
      id: `address-${suffix}`, communityId: 'synthetic-community', buildingName: `合成楼 ${suffix}`,
      unit: '1', room: '101', isDefault: index === 0 })) };
  const page = env.instance('miniprogram/pages/membership/index.js');
  await page.load();
  assert.equal(page.data.plans[0].name, '合成计划 A');
  const readB = page.addressChange({ detail: { value: 1 } });
  await tick();
  const readC = page.addressChange({ detail: { value: 2 } });
  latest.resolve(plan('C'));
  await readC;
  if (oldOutcome === 'success') old.resolve(plan('B'));
  else old.reject(Error('合成旧地址失败'));
  await readB;
  assert.equal(page.data.addressIndex, 2);
  assert.equal(page.data.addressText, '合成楼 c 1 101');
  assert.equal(page.data.plans[0].name, '合成计划 C');
  assert.equal(page.data.ready, true);
  assert.equal(page.data.loading, false);
  assert.equal(page.data.error, '');
  return { oldOutcome, addressIndex: page.data.addressIndex,
    shownPlan: page.data.plans[0].name, ready: page.data.ready, error: page.data.error };
}

(async () => {
  const results = [await run('success'), await run('failure')];
  console.log(JSON.stringify({ scope: 'P09 actual page; synthetic address switch and reversed responses; no cloud writes',
    controlsPassed: results.length, results }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
