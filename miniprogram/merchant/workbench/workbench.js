const api = require('../../utils/api');
const { merchantStatusNames } = require('../../utils/status-labels');
Page({
  data: { loading: true, error: '', merchant: null, merchantStatusNames },
  onShow() { this.visible = true; return this.load(); },
  onHide() {
    this.visible = false;
    this.verified = false;
    this.read = (this.read || 0) + 1;
    // 保留 QA17 的数据快照，但返回重新核验前不展示业务内容。
    this.setData({ loading: true, error: '', merchant: null });
  },
  onUnload() { this.visible = false; this.read = (this.read || 0) + 1; },
  currentMerchant() {
    const user = getApp().globalData.user;
    return !!(this.visible && this.verified && user?._id === this.ownerId &&
      user?.merchantId === this.ownerMerchantId && user?.communityId === this.ownerCommunityId &&
      user?.roles?.includes('merchant'));
  },
  changedRead(read, user) {
    if (!this.visible || this.read !== read) return true;
    if (!user?._id) return false;
    const current = getApp().globalData.user;
    if (current?._id === user._id && current?.merchantId === user.merchantId &&
        current?.communityId === user.communityId && current?.roles?.includes('merchant')) return false;
    this.verified = false;
    this.setData({ loading: false, merchant: null, error: '登录资料已变化，请重新加载' });
    return true;
  },
  async load() {
    if (!this.visible) return;
    const read = this.read = (this.read || 0) + 1;
    const app = getApp();
    let user = app.globalData.user;
    let userId = user?._id;
    const current = () => this.visible && this.read === read &&
      (!userId || app.globalData.user?._id === userId);
    this.verified = false;
    this.setData({ loading: true, error: '' });
    try {
      user = await app.ensureSession();
      if (this.changedRead(read, user)) return;
      if (!current()) return;
      userId = user?._id;
      if (!userId) throw Error('登录资料暂不可用，请重试');
      if (!current()) return;
      const result = await api.call('merchant', 'myApplication', {},
        { loading: false, silent: true, redirectOnForbidden: false, isActive: current });
      if (this.changedRead(read, user)) return;
      if (!current()) return;
      this.ownerId = userId; this.ownerMerchantId = user.merchantId;
      this.ownerCommunityId = user.communityId;
      this.verified = true;
      this.setData({ merchant: result.merchant });
    } catch (error) {
      if (!this.changedRead(read, user) && current()) this.setData({ error: error.message || '工作台加载失败' });
    }
    finally {
      if (!this.changedRead(read, user) && current()) this.setData({ loading: false });
    }
  },
  apply() { if (this.currentMerchant()) wx.navigateTo({ url: '/merchant/apply/apply' }); },
  services() { if (this.currentMerchant()) wx.navigateTo({ url: '/merchant/services/services' }); },
  orders() { if (this.currentMerchant()) wx.navigateTo({ url: '/merchant/orders/orders' }); }
});
