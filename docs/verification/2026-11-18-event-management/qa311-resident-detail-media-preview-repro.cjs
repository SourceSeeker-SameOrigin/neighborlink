// Actual P39/P42 pages and media-links; stale callbacks must be ignored.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const pages = [
  { route: 'P39', file: 'miniprogram/board/detail/detail.js', idKey: 'postId', dataKey: 'post', imagesKey: 'imageUrls' },
  { route: 'P42', file: 'miniprogram/idle/detail/detail.js', idKey: 'itemId', dataKey: 'item', imagesKey: 'images' }
];

async function check(target, boundary, outcome) {
  const env = runtime();
  const previews = [], toasts = [];
  env.wx.previewImage = options => previews.push(options);
  env.wx.showToast = options => toasts.push(options);
  env.app.globalData.user = { _id: 'resident-a', communityId: 'community-a', buildingId: 'building-a', roles: ['resident'] };
  const page = env.instance(target.file);
  const itemId = target.route + '-synthetic';
  const fileId = 'cloud://synthetic/' + target.route + '/' + boundary + '-' + outcome + '.jpg';
  page.onLoad({ id: itemId });
  page[target.idKey] = itemId;
  page.ownerId = 'resident-a';
  page.ownerCommunityId = 'community-a';
  page.readSequence = 1;
  page.setData({ [target.dataKey]: { _id: itemId, [target.imagesKey]: [fileId] } });
  assert.equal(page.currentDetail(), true);

  const links = env.load('miniprogram/utils/media-links.js');
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  links.register({ [fileId]: { url: '', expiresAt: 0 } }, async () => {
    await gate;
    if (outcome === 'error') throw Error('合成图片读取失败');
    links.register({ [fileId]: { url: 'https://synthetic.invalid/signed.jpg', expiresAt: Date.now() + 60000 } }, async () => {});
  });

  page.preview({ currentTarget: { dataset: { url: fileId } } });
  if (boundary === 'hide') page.onHide();
  if (boundary === 'switch-user') env.app.globalData.user = {
    _id: 'resident-b', communityId: 'community-b', buildingId: 'building-b', roles: ['resident'] };
  if (boundary !== 'normal') assert.equal(page.currentDetail(), false);
  release();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(previews.length, boundary === 'normal' && outcome === 'success' ? 1 : 0);
  assert.equal(toasts.length, boundary === 'normal' && outcome === 'error' ? 1 : 0);
  return { route: target.route, boundary, outcome, previewCalls: previews.length, toastCalls: toasts.length,
    pageStillAuthorized: page.currentDetail(), cloudRequests: env.requests.length };
}

(async () => {
  const results = [];
  for (const target of pages) {
    for (const boundary of ['normal', 'hide', 'switch-user']) {
      for (const outcome of ['success', 'error']) results.push(await check(target, boundary, outcome));
    }
  }
  console.log(JSON.stringify({ scope: 'actual P39/P42 pages and media-links; synthetic URLs only', results }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
