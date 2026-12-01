// Actual P46/P20/P21 pages and media-links; stale callbacks must be ignored.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const pages = [
  {
    route: 'P46', file: 'miniprogram/idle/sale/sale.js',
    setup(page, id, fileId) {
      page.onLoad({ id }); page.ownerId = 'owner-a'; page.ownerCommunityId = 'community-a'; page.sequence = 1;
      page.setData({ order: { _id: id, status: 'accepted' }, photos: [fileId] });
    },
    active: page => page.currentOrder(),
    leave: page => page.onHide()
  },
  {
    route: 'P20', file: 'miniprogram/admin/order/order.js',
    setup(page, id, fileId) {
      page.onLoad({ id }); page._ownerId = 'owner-a'; page._ownerCommunityId = 'community-a';
      page._ownerRole = 'admin'; page.sequence = 1;
      page.setData({ order: { _id: id, photos: [fileId] }, readOnly: false });
    },
    active: page => page.currentOrder(),
    leave: page => page.onHide()
  },
  {
    route: 'P21', file: 'miniprogram/admin/providers/providers.js',
    setup(page, id, fileId) {
      page._listOwnerId = 'owner-a'; page._listCommunityId = 'community-a'; page.sequence = 1;
      page.setData({ rows: [{ _id: id, kycFileIds: [fileId] }] });
    },
    active: page => page.currentOwner(),
    leave: page => page.onHide()
  }
];

async function check(target, boundary, outcome) {
  const env = runtime();
  const previews = [], toasts = [];
  env.wx.previewImage = options => previews.push(options);
  env.wx.showToast = options => toasts.push(options);
  env.app.globalData.user = { _id: 'owner-a', communityId: 'community-a', roles: ['admin'] };
  const page = env.instance(target.file);
  const id = target.route + '-synthetic';
  const fileId = 'cloud://synthetic/' + target.route + '/' + boundary + '-' + outcome + '.jpg';
  target.setup(page, id, fileId);
  assert.ok(target.active(page));

  const links = env.load('miniprogram/utils/media-links.js');
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  links.register({ [fileId]: { url: '', expiresAt: 0 } }, async () => {
    await gate;
    if (outcome === 'error') throw Error('合成图片读取失败');
    links.register({ [fileId]: { url: 'https://synthetic.invalid/signed.jpg', expiresAt: Date.now() + 60000 } }, async () => {});
  });

  page.preview({ currentTarget: { dataset: { url: fileId } } });
  if (boundary === 'hide') target.leave(page);
  if (boundary === 'switch-user') env.app.globalData.user = {
    _id: 'owner-b', communityId: 'community-b', roles: ['admin'] };
  if (boundary !== 'normal') assert.ok(!target.active(page));
  release();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(previews.length, boundary === 'normal' && outcome === 'success' ? 1 : 0);
  assert.equal(toasts.length, boundary === 'normal' && outcome === 'error' ? 1 : 0);
  return { route: target.route, boundary, outcome, previewCalls: previews.length, toastCalls: toasts.length,
    pageStillAuthorized: Boolean(target.active(page)), cloudRequests: env.requests.length };
}

(async () => {
  const results = [];
  for (const target of pages) {
    for (const boundary of ['normal', 'hide', 'switch-user']) {
      for (const outcome of ['success', 'error']) results.push(await check(target, boundary, outcome));
    }
  }
  console.log(JSON.stringify({ scope: 'actual P46/P20/P21 pages and media-links; synthetic URLs only', results }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
