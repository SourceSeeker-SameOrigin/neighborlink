// Execute the real seller income page with synthetic users and intercepted reads.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const seller = id => ({ _id: id, roles: ['resident'], communityId: 'community-a' });
const payout = id => ({ payoutId: id, payeeType: 'seller', amount: 100, state: 'success', createdAt: 1 });

async function scenario(changeUser) {
  let releaseSecond;
  const env = runtime((name, action, data) => {
    if (name === 'idle' && action === 'earnings')
      return { pending: 0, settled: 100, available: 100, payoutEnabled: true, canWithdraw: true };
    if (name === 'payout' && action === 'list' && data.offset === 0)
      return { list: [payout('first')], nextOffset: 1, hasMore: true };
    if (name === 'payout' && action === 'list' && data.offset === 1)
      return new Promise(resolve => { releaseSecond = () => resolve({ list: [payout('second')], nextOffset: 2, hasMore: false }); });
    throw Error(`Unexpected ${name}.${action}`);
  });
  env.app.globalData.user = seller('a');
  const page = env.instance('miniprogram/idle/income/income.js');
  await page.onShow();
  assert.equal(page.data.payouts.length, 1);
  const more = page.morePayouts();
  assert.equal(typeof releaseSecond, 'function');
  if (changeUser) env.app.globalData.user = seller('b');
  releaseSecond();
  await more;
  const observed = { changeUser, payoutIds: page.data.payouts.map(item => item.payoutId),
    paging: page.data.payoutPaging, ready: page.data.ready, error: page.data.error,
    requestOffsets: env.requests.filter(request => request[0] === 'payout').map(request => request[2].offset) };
  const desired = changeUser
    ? !observed.ready && !observed.paging && observed.payoutIds.length === 0 &&
      /身份.*变化|资料.*变化/.test(observed.error)
    : observed.ready && !observed.paging && observed.payoutIds.join(',') === 'first,second';
  page.onHide();
  return { ...observed, desired };
}

async function main() {
  const results = [await scenario(false), await scenario(true)];
  assert.deepEqual(results.map(result => result.desired), [true, false],
    'The baseline changed; inspect the result before updating the pending decision.');
  console.log(JSON.stringify({ scope: 'P47 seller payout pagination; synthetic reads only', results }, null, 2));
}

main().catch(error => { console.error(error.stack); process.exitCode = 1; });
