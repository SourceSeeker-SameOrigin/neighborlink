// Shared API timing with intercepted cloud calls. A passing script records the boundary; it does not prove a UI warning.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

async function run(order, leaveBeforeFlush = false) {
  const events = [];
  const finish = {};
  const env = runtime((_, action) => new Promise((resolve, reject) => { finish[action] = { resolve, reject }; }), { realApi: true });
  env.app.globalData.user = { _id: 'qa404-user', communityId: 'qa404-community' };
  env.wx.showLoading = () => events.push('showLoading');
  env.wx.hideLoading = () => events.push('hideLoading');
  env.wx.showToast = ({ title }) => events.push('toast:' + title);
  const api = env.load('miniprogram/utils/api.js');
  let active = true;
  const first = api.call('test', 'first', {}, { isActive: () => active }).catch(error => error);
  const second = api.call('test', 'second').catch(error => error);
  for (let i = 0; i < 8; i++) await Promise.resolve();
  if (order === 'failure-first') {
    finish.first.reject(Error('first failed'));
    await first;
    events.push('firstSettled');
    if (leaveBeforeFlush) active = false;
    finish.second.resolve({});
    await second;
  } else {
    finish.second.resolve({});
    await second;
    events.push('secondSettled');
    finish.first.reject(Error('first failed'));
    await first;
  }
  assert.equal(events.filter(x => x === 'showLoading').length, 1);
  assert.equal(events.filter(x => x === 'hideLoading').length, 1);
  assert.equal(events.filter(x => x === 'toast:first failed').length, leaveBeforeFlush ? 0 : 1);
  return events;
}

(async () => {
  const firstFailure = await run('failure-first');
  const lastFailure = await run('failure-last');
  const leftPage = await run('failure-first', true);
  assert.ok(firstFailure.indexOf('hideLoading') < firstFailure.indexOf('toast:first failed'));
  assert.ok(lastFailure.indexOf('hideLoading') < lastFailure.indexOf('toast:first failed'));
  console.log(JSON.stringify({ scope: 'miniprogram/utils/api.js; intercepted cloud calls',
    firstFailure, lastFailure, leftPage, pendingCounterBalanced: true, warningInSimulator: 'unverified', cloudWrites: 0 }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
