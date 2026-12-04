// Actual P07 unread callback; synthetic users and intercepted chat/listMine.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
};
const user = id => ({ _id: id, communityId: 'community-' + id,
  buildingId: 'building-' + id, roles: ['resident'] });

async function check(outcome) {
  const waiting = deferred();
  let env;
  env = runtime(async (name, action) => {
    if (name === 'order' && action === 'listMine') return { list: [], hasMore: false };
    if (name === 'chat' && action === 'list')
      return env.app.globalData.user._id === 'a' ? waiting.promise : { unreadTotal: 7 };
    throw Error('unexpected request ' + name + '.' + action);
  });
  env.app.globalData.user = user('a');
  let badge = '';
  const changes = [];
  env.wx.setTabBarBadge = options => { badge = options.text; changes.push(['set', badge]); };
  env.wx.removeTabBarBadge = () => { badge = ''; changes.push(['remove']); };
  const page = env.instance('miniprogram/pages/orders/list.js');
  const reading = page.onShow();
  for (let i = 0; i < 20 && !env.requests.some(request => request[1] === 'list'); i += 1)
    await Promise.resolve();
  assert.equal(env.requests.filter(request => request[1] === 'list').length, 1);
  env.app.globalData.user = user('b');
  await page.refreshUnread(); // The only path that can set B's tab badge.
  assert.equal(badge, '7');
  if (outcome === 'failure') waiting.reject(Error('A 的合成未读读取失败'));
  else waiting.resolve({ unreadTotal: 1 });
  await reading;
  return { oldOutcome: outcome, badgeAfterOldCallback: badge,
    badgeChanges: changes, currentUser: env.app.globalData.user._id };
}
Promise.all([check('success'), check('failure')]).then(results => {
  assert.equal(results[0].badgeAfterOldCallback, '7');
  assert.deepEqual(results[0].badgeChanges, [['set', '7']]);
  assert.equal(results[1].badgeAfterOldCallback, '7');
  assert.deepEqual(results[1].badgeChanges, [['set', '7']]);
  console.log(JSON.stringify({ scope: 'P07 actual page with synthetic A/B identities and unread responses',
    results, realChatReads: 0, realCloudWrites: 0 }, null, 2));
}).catch(error => { console.error(error.stack); process.exitCode = 1; });
