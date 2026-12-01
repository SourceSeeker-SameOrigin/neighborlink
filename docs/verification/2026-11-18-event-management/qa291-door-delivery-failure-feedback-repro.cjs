// Actual P10 consent switch; synthetic account and intercepted station write.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

async function check(failWrite) {
  let env;
  env = runtime(async (name, action) => {
    if (name === 'chat' && action === 'list') return { unreadTotal: 0 };
    if (name === 'merchant' && action === 'myApplication') return { merchant: null };
    if (name === 'station' && action === 'myApplication') return { application: null };
    if (name === 'station' && action === 'setDoorDelivery') {
      if (failWrite) throw Error('合成网络中断');
      env.app.globalData.user = { ...env.app.globalData.user, prefs: { doorDelivery: true } };
      return { enabled: true };
    }
    throw Error('unexpected request ' + name + '.' + action);
  });
  env.app.globalData.user = { _id: 'synthetic-resident', roles: ['resident'],
    communityId: 'synthetic-community', buildingId: 'synthetic-building',
    prefs: { doorDelivery: false } };
  env.app.globalData.community = { _id: 'synthetic-community',
    features: { stationDelivery: true }, enabledFeatures: { stationDelivery: true } };
  const page = env.instance('miniprogram/pages/me/me.js');
  await page.onShow();
  await page.doorDeliveryChange({ detail: { value: true } });
  const writes = env.requests.filter(request => request[0] === 'station' && request[1] === 'setDoorDelivery');
  assert.equal(writes.length, 1);
  assert.equal(page.data.loading, false);
  assert.equal(page.data.doorDeliveryBusy, false);
  return { write: failWrite ? 'rejected' : 'accepted', switchValue: page.data.doorDelivery,
    visibleError: page.data.error || page.data.doorDeliveryError, writes: writes.length };
}

Promise.all([check(false), check(true)]).then(results => {
  assert.equal(results[0].switchValue, true);
  assert.equal(results[0].visibleError, '');
  assert.equal(results[1].switchValue, false);
  assert.match(results[1].visibleError, /设置未确认.*合成网络中断/);
  console.log(JSON.stringify({ scope: 'P10 actual page; synthetic consent write and readback',
    results, realConsentWrites: 0 }, null, 2));
}).catch(error => { console.error(error.stack); process.exitCode = 1; });
