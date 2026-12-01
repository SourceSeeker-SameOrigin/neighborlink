// Actual P20/P21/P27 pages; synthetic signed URLs. Verifies competing photo clicks without CloudBase.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const pages = [
  {
    route: 'P20', file: 'miniprogram/admin/order/order.js',
    setup(page, id, fileA, fileB) {
      page.onLoad({ id }); page._ownerId = 'admin-a'; page._ownerCommunityId = 'community-a';
      page._ownerRole = 'admin'; page.sequence = 1;
      page.setData({ order: { _id: id, photos: [fileA, fileB] }, readOnly: false });
      assert.ok(page.currentOrder());
    }
  },
  {
    route: 'P21', file: 'miniprogram/admin/providers/providers.js',
    setup(page, id, fileA, fileB) {
      page._listOwnerId = 'admin-a'; page._listCommunityId = 'community-a'; page.sequence = 1;
      page.setData({ rows: [{ _id: id, kycFileIds: [fileA, fileB] }] });
      assert.ok(page.currentOwner());
    }
  },
  {
    route: 'P27', file: 'miniprogram/admin/chat/chat.js',
    setup(page, id, fileA, fileB) {
      page.onLoad({ caseType: 'complaint', orderId: id });
      page.ownerId = 'admin-a'; page.ownerCommunityId = 'community-a'; page.loadSequence = 1;
      page.setData({ auditConfirmed: true, messages: [
        { _id: 'm1', fileId: fileA }, { _id: 'm2', fileId: fileB }
      ] });
      assert.ok(page.authorized());
    }
  }
];

async function check(target) {
  const env = runtime();
  const previews = [];
  env.wx.previewImage = options => previews.push(options);
  env.app.globalData.user = { _id: 'admin-a', communityId: 'community-a', roles: ['admin'] };
  const page = env.instance(target.file);
  const fileA = 'cloud://synthetic/' + target.route + '/a.jpg';
  const fileB = 'cloud://synthetic/' + target.route + '/b.jpg';
  target.setup(page, target.route + '-synthetic', fileA, fileB);
  const links = env.load('miniprogram/utils/media-links.js');
  let releaseA;
  const gateA = new Promise(resolve => { releaseA = resolve; });
  links.register({ [fileA]: { url: '', expiresAt: 0 } }, async () => {
    await gateA;
    links.register({ [fileA]: { url: 'https://synthetic.invalid/a.jpg', expiresAt: Date.now() + 60000 } }, async () => {});
  });
  links.register({ [fileB]: { url: 'https://synthetic.invalid/b.jpg', expiresAt: Date.now() + 60000 } }, async () => {});
  page.preview({ currentTarget: { dataset: { url: fileA } } });
  page.preview({ currentTarget: { dataset: { url: fileB } } });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(previews.map(item => item.current), ['https://synthetic.invalid/b.jpg']);
  releaseA();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(previews.map(item => item.current), [
    'https://synthetic.invalid/b.jpg', 'https://synthetic.invalid/a.jpg'
  ]);
  return { route: target.route, clickOrder: ['a', 'b'], previewOrder: ['b', 'a'],
    stillAuthorized: Boolean(target.route === 'P20' ? page.currentOrder() :
      target.route === 'P21' ? page.currentOwner() : page.authorized()),
    cloudRequests: env.requests.length };
}

(async () => {
  const results = [];
  for (const target of pages) results.push(await check(target));
  console.log(JSON.stringify({ scope: 'actual P20/P21/P27 pages, synthetic URLs and native preview interception', results }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
