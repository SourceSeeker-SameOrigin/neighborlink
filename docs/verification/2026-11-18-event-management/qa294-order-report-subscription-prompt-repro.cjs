// P08 actual page and subscription helper, with synthetic orders and intercepted APIs.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const user = id => ({ _id: id, communityId: 'community-' + id, roles: ['resident'] });
const order = type => ({ _id: 'synthetic-order', serviceCode: type, kind: 'service', status: 'paid',
  pricing: { payAmount: 500, goodsCap: 0 }, detail: {}, timeline: [], refunds: [],
  canChat: false, canPay: false, canCancel: false });
const tick = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

async function run(type, phase) {
  let releaseTemplates;
  const requests = [];
  const env = runtime((name, action) => {
    requests.push(`${name}.${action}`);
    if (name === 'order' && action === 'detail') return order(type);
    if (name === 'order' && action === 'subscriptionTemplates')
      return new Promise(resolve => { releaseTemplates = () => resolve({ visitReport: 'synthetic-template' }); });
    if ((name === 'order' && action === 'subscribeVisitReport') ||
        (name === 'vacant' && action === 'subscribeReport')) return { authorized: true };
    throw Error(`unexpected ${name}.${action}`);
  });
  env.app.globalData.user = user('a');
  let prompts = 0;
  let finishPrompt;
  env.wx.requestSubscribeMessage = options => {
    prompts += 1;
    if (phase === 'prompt-hides') finishPrompt = () => options.success({ 'synthetic-template': 'accept' });
    else options.success({ 'synthetic-template': 'accept' });
  };
  const page = env.instance('miniprogram/pages/orders/detail.js');
  page.onLoad({ id: 'synthetic-order' });
  await page.onShow();
  const pending = type === 'visit' ? page.subscribeVisitReport() : page.subscribeVacantReport();
  await tick();
  assert.equal(typeof releaseTemplates, 'function', 'template read must be in flight');
  if (phase === 'hide') page.onHide();
  if (phase === 'switch') env.app.globalData.user = user('b');
  if (phase === 'refresh') await page.load();
  releaseTemplates();
  if (phase === 'prompt-hides') {
    await tick();
    assert.equal(typeof finishPrompt, 'function', 'native prompt must be pending');
    page.onHide();
    finishPrompt();
  }
  await pending;
  return { type, phase, prompts, reminderCount: env.store['subscriptionReminderCount:a:visitReport'] || 0,
    writes: requests.filter(item =>
    item === 'order.subscribeVisitReport' || item === 'vacant.subscribeReport').length };
}

(async () => {
  const results = [];
  for (const type of ['visit', 'vacant'])
    for (const phase of ['normal', 'hide', 'switch', 'refresh', 'prompt-hides']) results.push(await run(type, phase));
  for (const result of results) {
    assert.equal(result.prompts, ['normal', 'prompt-hides'].includes(result.phase) ? 1 : 0,
      `stale subscription prompt opened: ${result.type}/${result.phase}`);
    assert.equal(result.writes, result.phase === 'normal' ? 1 : 0);
    assert.equal(result.reminderCount, result.phase === 'normal' ? 1 : 0);
  }
  console.log(JSON.stringify({ scope: 'P08 actual page and subscription helper; synthetic identity and templates; no cloud writes',
    normalControls: results.filter(item => item.phase === 'normal').length,
    stalePrompts: results.filter(item => !['normal', 'prompt-hides'].includes(item.phase) && item.prompts > 0).length,
    results }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
