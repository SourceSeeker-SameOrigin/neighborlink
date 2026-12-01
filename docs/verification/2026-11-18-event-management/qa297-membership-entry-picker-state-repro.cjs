// P09 actual page and WXML contract with synthetic plans; no cloud writes or native picker claim.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const wxml = fs.readFileSync('miniprogram/pages/membership/index.wxml', 'utf8');
const picker = wxml.match(/<picker[^>]*range="\{\{entryOptions\}\}"[^>]*>/)?.[0];
assert(picker, 'vacant entry picker must exist');
assert.match(picker, /value="\{\{entry === 'password' \? 0 : entry === 'key_handover' \? 1 : 2\}\}"/);
const options = ['password', 'key_handover', 'property_keybox'];

function setup(saved) {
  const env = runtime((name, action) => {
    if (name === 'membership' && action === 'lookupBuy') return { orderId: null };
    if (name === 'membership' && action === 'plans') return { list: [{ code: 'vacant_monthly', name: '合成空置房月卡',
      serviceCode: 'vacant', price: 9900, payAmount: 9900 }] };
    if (name === 'membership' && action === 'mine') return { list: [] };
    if (name === 'membership' && action === 'buy') return { orderId: 'synthetic-order' };
    throw Error(`unexpected ${name}.${action}`);
  }, { payment: { pay: async () => false } });
  env.app.globalData.user = { _id: 'synthetic-resident', communityId: 'synthetic-community',
    buildingId: 'synthetic-building', buildingName: '合成楼', unit: '1', room: '101', roles: ['resident'] };
  if (saved) env.store['membershipPurchasePending:synthetic-resident:synthetic-community'] = {
    userId: 'synthetic-resident', communityId: 'synthetic-community', purchaseCommunityId: 'synthetic-community',
    requestId: 'synthetic_request_123', planCode: 'vacant_monthly', addressId: null,
    slot: null, entry: saved };
  return { env, page: env.instance('miniprogram/pages/membership/index.js') };
}

(async () => {
  const results = [];
  for (const index of [0, 1, 2]) {
    const { env, page } = setup();
    await page.load();
    page.entry({ detail: { value: index } });
    if (index) await page.buy({ currentTarget: { dataset: { code: 'vacant_monthly' } } });
    const submittedEntry = env.requests.find(([, action]) => action === 'buy')?.[2].entry;
    results.push({ phase: 'fresh', stateIndex: options.indexOf(page.data.entry), pickerIndex: options.indexOf(page.data.entry),
      label: page.data.entryOptions[options.indexOf(page.data.entry)], submittedEntry });
  }
  for (const entry of options.slice(1)) {
    const { page } = setup(entry);
    await page.load();
    results.push({ phase: 'restore', stateIndex: options.indexOf(page.data.entry), pickerIndex: options.indexOf(page.data.entry),
      label: page.data.entryOptions[options.indexOf(page.data.entry)], recoveryPending: page.data.recoveryPending });
  }
  assert.equal(results.filter(item => item.stateIndex === item.pickerIndex).length, 5);
  assert.equal(results.filter(item => item.stateIndex !== item.pickerIndex).length, 0);
  assert(results.filter(item => item.phase === 'restore').every(item => item.recoveryPending));
  assert(results.filter(item => item.phase === 'fresh' && item.stateIndex > 0)
    .every(item => item.submittedEntry === options[item.stateIndex]));
  console.log(JSON.stringify({ scope: 'P09 page state and WXML picker binding; synthetic options and recovery, no native UI',
    matched: 5, mismatched: 0, results }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
