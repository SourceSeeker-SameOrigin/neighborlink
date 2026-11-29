// Actual P35 page, synthetic idle conversation, intercepted chat calls only.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');
const { fixture } = require('../2026-11-09-remediation/cloud-fixture.cjs');

async function scenario(changeCommunity) {
  const env = runtime(async (name, action) => {
    assert.equal(name, 'chat');
    if (action === 'pull') return { list: [{ _id: 'message-1', content: '合成闲置消息', mine: false,
      createdAt: 1 }], firstId: 'message-1', lastId: 'message-1', hasMore: false,
      unread: 0, readOnly: false };
    if (action === 'send') return { messageId: 'message-2' };
    throw Error(`Unexpected chat.${action}`);
  }, { media: { uploadPhotos: async () => { throw Error('Media must not be used'); } } });
  env.app.globalData.user = { _id: 'resident-a', communityId: 'community-a', roles: ['resident'] };
  const page = env.instance('miniprogram/chat/room/room.js');
  page.onLoad({ conversationId: 'idle-conversation' });
  await page.onShow();
  assert.equal(page.data.ready, true);
  page.setData({ content: '合成回复' });
  if (changeCommunity) env.app.globalData.user = { ...env.app.globalData.user, communityId: 'community-b' };
  const beforeSend = { ready: page.data.ready, messages: page.data.messages.length };
  await page.send();
  const observed = { changeCommunity, beforeSend, ready: page.data.ready,
    messages: page.data.messages.length, error: page.data.error,
    sends: env.requests.filter(request => request[1] === 'send').length };
  const desired = changeCommunity
    ? observed.sends === 0 && !observed.ready && observed.messages === 0 &&
      /资料.*变化|重新加载/.test(observed.error)
    : observed.sends === 1 && observed.ready;
  page.onHide();
  return { ...observed, desired };
}

async function imageScenario() {
  let releaseUpload;
  const env = runtime(async (name, action) => {
    assert.equal(name, 'chat');
    if (action === 'pull') return { list: [], firstId: '', lastId: '', hasMore: false,
      unread: 0, readOnly: false };
    if (action === 'send') return { messageId: 'image-message' };
    throw Error(`Unexpected chat.${action}`);
  }, { media: { uploadPhotos: () => new Promise(resolve => {
    releaseUpload = () => resolve(['cloud://synthetic-chat-image']);
  }) } });
  env.app.globalData.user = { _id: 'resident-a', communityId: 'community-a', roles: ['resident'] };
  const page = env.instance('miniprogram/chat/room/room.js');
  page.onLoad({ conversationId: 'idle-conversation' });
  await page.onShow();
  const pending = page.image();
  assert.equal(typeof releaseUpload, 'function');
  env.app.globalData.user = { ...env.app.globalData.user, communityId: 'community-b' };
  releaseUpload();
  await pending;
  const observed = { sends: env.requests.filter(request => request[1] === 'send').length,
    ready: page.data.ready, messages: page.data.messages.length, error: page.data.error };
  page.onHide();
  return { ...observed, desired: observed.sends === 0 && !observed.ready };
}

async function main() {
  const results = [await scenario(false), await scenario(true)];
  assert.deepEqual(results.map(result => result.desired), [true, false],
    'The baseline changed; inspect results before updating the pending decision.');
  const image = await imageScenario();
  assert.equal(image.desired, false, 'The image callback baseline changed; inspect before updating evidence.');
  const communities = [
    { _id: 'community-a', status: 'active', features: { idle: true, chat: true } },
    { _id: 'community-b', status: 'active', features: { idle: true, chat: true } }
  ];
  const idle = fixture({ global: true, local: true, records: { communities,
    idleItems: [{ _id: 'item', communityId: 'community-a', sellerOpenid: 'seller',
      scope: 'community', status: 'on_sale' }],
    conversations: [{ _id: 'idle-conversation', type: 'idle', refId: 'item',
      communityId: 'community-a', members: ['actor', 'seller'], unread: { actor: 0 } }] } });
  idle.data.users[0].communityId = 'community-a';
  assert.equal((await idle.call('chat', 'pull', { conversationId: 'idle-conversation' })).ok, true);
  idle.data.users[0].communityId = 'community-b';
  const idleAfterSwitch = await idle.call('chat', 'pull', { conversationId: 'idle-conversation' });
  assert.equal(idleAfterSwitch.code, 'E_FORBIDDEN');
  const idleSendAfterSwitch = await idle.call('chat', 'send', { conversationId: 'idle-conversation',
    type: 'text', content: 'synthetic reply' });
  assert.equal(idleSendAfterSwitch.code, 'E_FORBIDDEN');

  const order = fixture({ global: true, local: true, records: { communities,
    orders: [{ _id: 'order', kind: 'service', communityId: 'community-a',
      userOpenid: 'actor', providerOpenid: 'provider', status: 'accepted' }],
    conversations: [{ _id: 'order-conversation', type: 'order', refId: 'order',
      communityId: 'community-a', members: ['actor', 'provider'], unread: { actor: 0 } }] } });
  order.data.users[0].communityId = 'community-b';
  const orderAfterSwitch = await order.call('chat', 'pull', { conversationId: 'order-conversation' });
  assert.equal(orderAfterSwitch.ok, true);
  console.log(JSON.stringify({ scope: 'P35 and actual chat.pull; synthetic records only', results, image,
    backend: { idleAfterSwitch: idleAfterSwitch.code, idleSendAfterSwitch: idleSendAfterSwitch.code,
      orderAfterSwitch: orderAfterSwitch.ok,
      writes: idle.writes.length + order.writes.length } }, null, 2));
}

main().catch(error => { console.error(error.stack); process.exitCode = 1; });
