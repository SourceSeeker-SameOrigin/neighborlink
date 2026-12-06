const api = require('../../utils/api');
const { yuan } = require('../../utils/money');
const { lifecycle, currentVisit, readList } = require('../../utils/visible-list');
const { discountText } = require('../presentation');

function pendingClaims(key) {
  return wx.getStorageSync(key) || {};
}

function finishClaim(key, templateId, requestId) {
  const pending = pendingClaims(key);
  if (pending[templateId]?.id !== requestId) return;
  delete pending[templateId];
  if (Object.keys(pending).length) wx.setStorageSync(key, pending);
  else wx.removeStorageSync(key);
}

Page({
  ...lifecycle,
  data: { loading: true, busy: false, error: '', list: [], pending: [] },
  onHide() {
    lifecycle.onHide.call(this);
    this._listOwnerId = null;
    this._listCommunityId = null;
    this.setData({ list: [], pending: [], busy: false, loading: false, error: '' });
  },
  onUnload() { this.onHide(); lifecycle.onUnload.call(this); },
  load() {
    this._listOwnerId = null;
    this._listCommunityId = null;
    return readList(this, { list: [], busy: false, pending: [] }, '优惠券加载失败', async (user, options) => {
      const { list } = await api.call('coupon', 'center', {}, options);
      if (!options.isActive()) return;
      this._listOwnerId = user._id;
      this._listCommunityId = user.communityId;
      return { pending: Object.values(pendingClaims('couponClaim:' + user._id))
        .filter(item => !item.communityId || item.communityId === user.communityId), list: list.map(item => ({
        ...item, discountText: discountText(item),
        thresholdText: item.threshold ? '满 ' + yuan(item.threshold) + ' 元可用' : '无门槛'
      })) };
    }, this._pendingClaim, { list: [], pending: [], busy: false });
  },
  async claim(event) {
    const visible = currentVisit(this);
    const user = getApp().globalData.user;
    if (!visible() || this.data.loading || this._pendingClaim || this.data.busy) return;
    if (!user?._id || user._id !== this._listOwnerId || user.communityId !== this._listCommunityId)
      return this.load();
    const active = () => visible() && getApp().globalData.user?._id === user._id &&
      getApp().globalData.user?.communityId === user.communityId;
    const templateId = event.currentTarget.dataset.id;
    if (!templateId) return;
    const key = 'couponClaim:' + user._id;
    let receipt;
    let pending;
    this.setData({ busy: true, error: '' });
    try {
      pending = pendingClaims(key);
      const listed = this.data.list.some(item => item._id === templateId);
      if (!listed && !pending[templateId]) return;
      receipt = pending[templateId];
      if (receipt?.communityId && receipt.communityId !== user.communityId) return;
      if (receipt && !receipt.communityId && !listed) {
        this.setData({ error: '请返回原小区核对上次领取结果' });
        return;
      }
      if (!receipt) {
        const template = this.data.list.find(item => item._id === templateId);
        receipt = { id: Date.now().toString(36) + '_' + Math.random().toString(36).slice(2),
          templateId, name: template?.name || '优惠券', communityId: user.communityId };
        wx.setStorageSync(key, { ...pending, [templateId]: receipt });
        pending[templateId] = receipt;
      }
      const request = api.call('coupon', 'claim', { templateId, requestId: receipt.id },
        { loading: false, silent: true, redirectOnForbidden: false, isActive: active });
      this._pendingClaim = request;
      await request;
      finishClaim(key, templateId, receipt.id);
      if (active()) {
        wx.showToast({ title: '领取成功', icon: 'success' });
        await this.load();
      }
    } catch (error) {
      if (receipt && (['E_FORBIDDEN', 'E_FEATURE_OFF'].includes(error.code) ||
          (error.code === 'E_INVALID_PARAM' && receipt.communityId))) {
        finishClaim(key, templateId, receipt.id);
        delete pending[templateId];
      }
      if (active()) this.setData({ error: error.message || '领取失败', pending: Object.values(pending || {}) });
    } finally {
      this._pendingClaim = null;
      if (active()) this.setData({ busy: false });
      else if (visible()) await this.load();
    }
  }
});
