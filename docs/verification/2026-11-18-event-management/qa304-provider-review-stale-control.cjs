// P21 actual review/suspend handlers; synthetic identity and intercepted admin calls.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const user = id => ({ _id: id, communityId: 'synthetic-community', roles: ['admin'] });
const row = { _id: 'synthetic-provider', status: 'approved', certs: [], realName: '合成服务员', insuranceUntil: null };
const tick = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

async function setup() {
  const writes = [];
  const env = runtime((name, action, data) => {
    if (name === 'admin' && action === 'listProviders') return { list: [row], hasMore: false };
    if (name === 'admin' && ['reviewProvider', 'suspendProvider'].includes(action)) {
      writes.push({ action, data }); return {};
    }
    throw Error(`unexpected ${name}.${action}`);
  });
  env.app.globalData.user = user('a');
  const page = env.instance('miniprogram/admin/providers/providers.js');
  await page.onShow();
  assert.equal(page.data.rows.length, 1);
  return { env, page, writes };
}

(async () => {
  const normal = await setup();
  await normal.page.review({ currentTarget: { dataset: { index: 0, level: 2 } } });
  assert.deepEqual(normal.writes.map(item => item.action), ['reviewProvider']);

  const changed = await setup();
  changed.env.app.globalData.user = user('b');
  await changed.page.review({ currentTarget: { dataset: { index: 0, level: 2 } } });
  assert.equal(changed.writes.length, 0);

  const modal = await setup();
  let answer;
  modal.env.wx.showModal = options => { answer = options.success; };
  const pending = modal.page.suspend({ currentTarget: { dataset: { id: row._id } } });
  await tick();
  assert.equal(typeof answer, 'function');
  modal.env.app.globalData.user = user('b');
  answer({ confirm: true });
  await pending;
  assert.equal(modal.writes.length, 0);

  const hidden = await setup();
  hidden.page.onHide();
  await hidden.page.review({ currentTarget: { dataset: { index: 0, level: 2 } } });
  assert.equal(hidden.writes.length, 0);
  console.log(JSON.stringify({ scope: 'P21 actual handlers; synthetic identities and confirmation; no cloud writes',
    controlsPassed: 4, normalWrites: normal.writes.length, changedWrites: changed.writes.length,
    oldModalWrites: modal.writes.length, hiddenWrites: hidden.writes.length }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
