// Actual P08, subscription helper, and P14; synthetic template responses and no cloud writes.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const env = runtime((name, action) => {
  if (name === 'order' && action === 'detail') return { _id: 'visit-order', kind: 'service', serviceCode: 'visit', status: 'paid',
    pricing: { payAmount: 500, goodsCap: 0 }, detail: {}, timeline: [], refunds: [], canChat: false };
  if (name === 'order' && action === 'subscriptionTemplates')
    return { visitReport: 'visit-template', newTask: 'task-template' };
  if (name === 'order' && action === 'subscribeVisitReport') return { authorized: true };
  if (name === 'provider' && action === 'myStatus') return { provider: { status: 'approved', insuranceUntil: '2027-01-01T00:00:00Z' },
    todayCount: 0, todayIncome: 0 };
  if (name === 'provider' && action === 'myTasks') return { list: [], hasMore: false };
  throw Error(`unexpected ${name}.${action}`);
});
env.app.globalData.user = { _id: 'synthetic-user', communityId: 'synthetic-community',
  roles: ['resident', 'provider'] };
env.app.globalData.community = { features: {} };
const granted = [];
env.wx.requestSubscribeMessage = options => {
  granted.push(...options.tmplIds);
  options.success(Object.fromEntries(options.tmplIds.map(id => [id, 'accept'])));
};

(async () => {
  const detail = env.instance('miniprogram/pages/orders/detail.js');
  detail.onLoad({ id: 'visit-order' });
  await detail.onShow();
  await detail.subscribeVisitReport();
  const afterReport = env.store['subscriptionReminderCount:synthetic-user:visitReport'];
  const workbench = env.instance('miniprogram/provider/workbench/workbench.js');
  await workbench.onShow();
  const displayedBeforeTaskConsent = workbench.data.remainingReminders;
  const subscriptions = env.load('miniprogram/utils/subscriptions.js');
  await subscriptions.request(['newTask']);
  const afterTaskConsent = subscriptions.remaining();
  subscriptions.consume();
  const afterTaskConsumed = subscriptions.remaining();
  workbench.onHide();
  env.app.globalData.user = { _id: 'other-user', communityId: 'other-community',
    roles: ['resident', 'provider'] };
  const otherWorkbench = env.instance('miniprogram/provider/workbench/workbench.js');
  await otherWorkbench.onShow();
  const displayedForOtherUser = otherWorkbench.data.remainingReminders;
  assert.deepEqual(granted, ['visit-template', 'task-template']);
  assert.equal(afterReport, 1);
  assert.equal(displayedBeforeTaskConsent, 0);
  assert.equal(afterTaskConsent, 1);
  assert.equal(afterTaskConsumed, 0);
  assert.equal(displayedForOtherUser, 0);
  console.log(JSON.stringify({ scope: 'actual P08, subscription helper and P14; synthetic one-time grants; no real subscription or task',
    granted, afterReport, displayedBeforeTaskConsent, afterTaskConsent, displayedForOtherUser }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
