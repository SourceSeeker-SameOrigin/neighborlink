// Actual P09 and membership.skipToday against local synthetic records; no cloud or payment.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');
const { fixture } = require('../2026-11-09-remediation/cloud-fixture.cjs');

const card = { _id: 'synthetic-card', userOpenid: 'actor', communityId: 'c', serviceCode: 'trash',
  status: 'active', slot: 'evening', startAt: new Date(Date.now() - 86400000),
  endAt: new Date(Date.now() + 30 * 86400000), skipDates: [] };
const cloud = fixture({ allowWrites: true, records: { memberships: [card], orders: [] } });
let firstResponseLost = true;
const env = runtime(async (name, action, body) => {
  if (name !== 'membership') throw Error(`unexpected ${name}.${action}`);
  if (action === 'plans') return { list: [{ code: 'trash_monthly', name: '合成垃圾月卡', payAmount: 500, price: 500 }] };
  if (action === 'mine') return { list: structuredClone(cloud.data.memberships) };
  if (action === 'skipToday') {
    const result = await cloud.call('membership', 'skipToday', body);
    if (firstResponseLost) { firstResponseLost = false; throw Error('合成响应丢失'); }
    return result;
  }
  throw Error(`unexpected ${name}.${action}`);
});
env.app.globalData.user = { _id: 'u', communityId: 'c', buildingId: 'building-c',
  buildingName: '合成楼', unit: '1', room: '101', roles: ['resident'] };
env.wx.showModal = options => options.success({ confirm: true });

(async () => {
  const page = env.instance('miniprogram/pages/membership/index.js');
  await page.load();
  assert.equal(page.data.ready, true);
  const event = { currentTarget: { dataset: { id: card._id } } };
  await page.skip(event);
  assert.match(page.data.error, /合成响应丢失/);
  assert.equal(cloud.data.memberships[0].skipDates.length, 1);
  await page.skip(event);
  assert.equal(cloud.data.memberships[0].skipDates.length, 1);
  assert.equal(page.data.error, '');
  assert.equal(env.requests.filter(([, action]) => action === 'skipToday').length, 2);
  console.log(JSON.stringify({ scope: 'P09 and actual membership.skipToday; synthetic lost response, two user confirmations; no cloud writes',
    firstReplyLost: true, skipCalls: 2, recordedDates: cloud.data.memberships[0].skipDates.length,
    finalError: page.data.error, pageReady: page.data.ready }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
