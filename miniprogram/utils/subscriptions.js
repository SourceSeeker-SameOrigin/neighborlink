const api = require('./api');

const KEY = 'subscriptionReminderCount';
const storageKey = (userId, templateKey) => `${KEY}:${userId}:${templateKey}`;
const ownerId = () => getApp().globalData.user?._id || '';

async function request(keys, options = {}) {
  const userId = ownerId();
  const active = () => userId && ownerId() === userId &&
    (typeof options.isActive !== 'function' || options.isActive());
  try {
    if (!active()) return 0;
    const ids = await api.call('order', 'subscriptionTemplates', {}, { loading: false, silent: true, isActive: active });
    if (!active()) return 0;
    const entries = keys.map(key => [key, ids[key]]).filter(([, id]) => Boolean(id));
    const templates = [...new Set(entries.map(([, id]) => id))];
    if (!templates.length || typeof wx.requestSubscribeMessage !== 'function') return 0;
    const result = await new Promise((resolve, reject) => wx.requestSubscribeMessage({ tmplIds: templates, success: resolve, fail: reject }));
    if (!active()) return 0;
    for (const [key, id] of entries) {
      if (result[id] !== 'accept') continue;
      const itemKey = storageKey(userId, key);
      wx.setStorageSync(itemKey, Math.max(0, Number(wx.getStorageSync(itemKey) || 0)) + 1);
    }
    return templates.filter(id => result[id] === 'accept').length;
  } catch (_) { return 0; }
}

function consume(templateKey = 'newTask') {
  const userId = ownerId();
  if (!userId) return 0;
  const itemKey = storageKey(userId, templateKey);
  const count = Math.max(0, Number(wx.getStorageSync(itemKey) || 0) - 1);
  wx.setStorageSync(itemKey, count);
  return count;
}

function remaining(templateKey = 'newTask') {
  const userId = ownerId();
  return userId ? Math.max(0, Number(wx.getStorageSync(storageKey(userId, templateKey)) || 0)) : 0;
}

module.exports = { request, consume, remaining };
