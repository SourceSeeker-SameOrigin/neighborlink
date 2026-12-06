const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

function dateChoice(value) {
  let definition;
  vm.runInNewContext(fs.readFileSync('miniprogram/components/admin-date-choice/index.js', 'utf8'), {
    Component: value => { definition = value; },
    require: () => require('../../../miniprogram/utils/date-range'),
    Date, Array, String, Number
  });
  const changes = [];
  const component = { properties: { value, disabled: false }, data: { ...definition.data },
    setData(patch) { Object.assign(this.data, patch); },
    triggerEvent(name, detail) { changes.push({ name, detail }); }, ...definition.methods };
  return { component, changes };
}

async function invalidPublish(kind, field, value) {
  const calls = [];
  const env = runtime(async (name, action, data) => {
    if (name === 'catalog' && action === 'getCommunity') return { _id: 'c1', dutyWindows: [], enabledFeatures: { board: true, idle: true } };
    calls.push([name, action, data]);
    throw Error('意外创建请求');
  });
  env.app.globalData.user = { _id: 'u1', communityId: 'c1', roles: ['resident'] };
  const page = env.instance(`miniprogram/${kind}/create/create.js`);
  page.onLoad(kind === 'board' ? { type: 'ask' } : {});
  await page.onShow();
  assert.equal(page.data.ready, true);
  page.setData(kind === 'board'
    ? { title: '有效标题', content: '有效正文' }
    : { title: '有效标题', desc: '有效描述', priceYuan: '5.00' });
  page.setData({ [field]: value });
  await page.submit();
  assert.equal(calls.length, 0);
  assert.equal(page.pendingRequest == null, true);
  assert.match(page.data.error, /请填写/);
}

(async () => {
  for (const [kind, field, max] of [
    ['board', 'title', 100], ['board', 'content', 2000],
    ['idle', 'title', 80], ['idle', 'desc', 2000]
  ]) {
    for (const value of ['', '  ', '字'.repeat(max + 1)]) await invalidPublish(kind, field, value);
  }
  for (const date of ['2026-12-01', '2024-02-29', '1900-01-01']) {
    const { component, changes } = dateChoice(date);
    component.openDate();
    assert.equal(component.data.open, true);
    component.confirmDate();
    assert.equal(changes.length, 0);
    assert.equal(component.data.open, false);
  }
  const { component, changes } = dateChoice('2024-03-31');
  component.openDate(); component.selectMonth({ detail: { value: '1' } });
  component.confirmDate();
  assert.equal(changes.length, 0);
  assert.equal(component.data.open, true);
  assert.match(component.data.error, /不存在/);
  component.cancelDate();
  assert.equal(component.data.open, false);
  assert.equal(changes.length, 0);
  const changed = dateChoice('2026-12-31');
  changed.component.openDate();
  changed.component.selectMonth({ detail: { value: '0' } });
  changed.component.selectDay({ detail: { value: '0' } });
  changed.component.confirmDate();
  assert.equal(changed.changes[0].detail.value, '2026-01-01');
  const blocked = dateChoice('2026-12-01');
  blocked.component.properties.disabled = true;
  blocked.component.openDate();
  assert.equal(blocked.component.data.open, false);
  console.log(JSON.stringify({ requiredFieldCases: 12, invalidCreateCalls: 0,
    controlledDateCases: 7, realCloudWrites: 0 }));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
