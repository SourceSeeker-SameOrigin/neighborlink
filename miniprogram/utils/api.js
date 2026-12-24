let pending = 0;
let deferredToasts = [];

function flushToasts() {
  if (pending !== 0) return;
  const queued = deferredToasts;
  deferredToasts = [];
  for (const { title, isActive } of queued) {
    if (typeof isActive !== 'function' || isActive()) wx.showToast({ title, icon: 'none' });
  }
}

async function call(name, action, data = {}, options = {}) {
  const userAtRequest = typeof getApp === 'function' ? getApp()?.globalData?.user : null;
  const ownerId = userAtRequest?._id;
  const ownerCommunityId = userAtRequest?.communityId;
  const loading = options.loading !== false;
  let released = false;
  const releaseLoading = () => {
    if (loading && !released) {
      released = true;
      if (--pending === 0) { wx.hideLoading(); flushToasts(); }
    }
  };
  if (loading && pending++ === 0) wx.showLoading({ title: '请稍候', mask: true });
  try {
    const response = await wx.cloud.callFunction({ name, data: { ...data, action } });
    const result = response.result;
    if (!result || result.ok !== true) {
      const error = new Error(result && result.message || '服务暂不可用，请重试');
      error.code = result && result.code || 'E_INTERNAL';
      throw error;
    }
    if (result.data && result.data._media) {
      const links = require('./media-links');
      const snapshot = JSON.parse(JSON.stringify(data));
      const mediaRedirectOnForbidden = options.mediaRedirectOnForbidden ?? options.redirectOnForbidden;
      links.register(result.data._media, () => call(name, action, snapshot, {
        loading: false, silent: true, redirectOnForbidden: mediaRedirectOnForbidden,
        mediaRedirectOnForbidden, isActive: options.isActive
      }));
      delete result.data._media;
    }
    return result.data;
  } catch (error) {
    const currentUser = typeof getApp === 'function' ? getApp()?.globalData?.user : null;
    if (ownerId && (currentUser?._id !== ownerId || currentUser?.communityId !== ownerCommunityId)) {
      const changed = new Error('登录资料已变化，请重新加载');
      changed.code = 'E_SESSION_CHANGED';
      error = changed;
    }
    releaseLoading();
    const active = typeof options.isActive !== 'function' || options.isActive();
    if (active && !options.silent) {
      deferredToasts.push({ title: error.message || '网络连接失败，请重试', isActive: options.isActive });
      flushToasts();
    }
    if (active && options.redirectOnForbidden !== false && error.code === 'E_FORBIDDEN') wx.switchTab({ url: '/pages/index/index' });
    throw error;
  } finally {
    releaseLoading();
  }
}

module.exports = { call };
