const api = require('../../utils/api');
Page({
  data: { loading: true, busy: false, error: '', rows: [], hasMore: true },
  onShow() { this._hidden = false; return this.load(true); },
  onHide() {
    this._hidden = true;
    this.sequence = (this.sequence || 0) + 1;
    this._ownerId = null;
    this._ownerCommunityId = null;
    this.setData({ rows: [], hasMore: false, loading: false, busy: false, error: '' });
  },
  onUnload() { this.onHide(); this._closed = true; },
  currentOwner(sequence = this.sequence) {
    const user = getApp().globalData.user;
    return !this._closed && !this._hidden && sequence === this.sequence &&
      this._ownerId && user?._id === this._ownerId &&
      user?.communityId === this._ownerCommunityId && user.roles?.includes('admin');
  },
  scopeMatches(user) { const current = getApp().globalData.user; return Boolean(user?._id &&
    current?._id === user._id && current.communityId === user.communityId &&
    user.roles?.includes('admin') && current.roles?.includes('admin')); },
  invalidateIdentity() {
    if (this._closed || this._hidden) return;
    this.sequence = (this.sequence || 0) + 1;
    this._ownerId = null;
    this._ownerCommunityId = null;
    this.setData({ rows: [], hasMore: false, loading: false, busy: false,
      error: '登录身份已变化，请重新加载' });
  },
  onReachBottom() { if (this.data.hasMore && !this.data.loading) this.load(); },
  retry() { return this.load(this._failedReset !== false); },
  async load(reset = false) {
    if (this._closed || this._hidden || (!reset && (this.data.loading || this.data.busy || !this.data.hasMore))) return;
    const sequence = this.sequence = (this.sequence || 0) + 1;
    const isActive = () => !this._closed && !this._hidden && sequence === this.sequence;
    const offset = reset ? 0 : this.data.rows.length;
    this._failedReset = reset;
    if (reset) { this._ownerId = null; this._ownerCommunityId = null; }
    this.setData({ loading: true, error: '', ...(reset ? { rows: [], hasMore: true } : {}) });
    let user;
    try {
      user = await getApp().ensureSession();
      if (!isActive()) return;
      if (!this.scopeMatches(user)) { this.invalidateIdentity(); return; }
      if (!reset && this._ownerId !== user._id) throw new Error('审核身份已变化，请重新加载');
      const result = await api.call('station', 'listApplications', { status: 'pending', offset },
        { loading: false, silent: true, redirectOnForbidden: false,
          isActive: () => isActive() && this.scopeMatches(user) });
      if (!isActive()) return;
      if (!this.scopeMatches(user)) { this.invalidateIdentity(); return; }
      this._ownerId = user._id;
      this._ownerCommunityId = user.communityId;
      this.setData({ rows: reset ? result.list : this.data.rows.concat(result.list), hasMore: result.hasMore });
    } catch (error) {
      if (isActive()) {
        if (user && !this.scopeMatches(user)) { this.invalidateIdentity(); return; }
        const clear = reset || error.code === 'E_FORBIDDEN' || !this._ownerId ||
          getApp().globalData.user?._id !== this._ownerId;
        if (clear) this._ownerId = null;
        this.setData({ ...(clear ? { rows: [], hasMore: false } : {}), error: error.message || '驿站申请加载失败' });
      }
    }
    finally { if (isActive()) this.setData({ loading: false }); }
  },
  async review(event) {
    if (!this.currentOwner() || this.data.busy || this.data.loading) return;
    const row = this.data.rows[event.currentTarget.dataset.index];
    if (!row) return;
    const sequence = this.sequence;
    const status = event.currentTarget.dataset.status;
    let reviewNote = '';
    if (status === 'rejected') {
      const answer = await new Promise(resolve => wx.showModal({ title: '拒绝申请', editable: true, placeholderText: '填写原因（选填）', success: resolve }));
      if (!answer.confirm) return;
      reviewNote = answer.content || '';
    } else {
      const answer = await new Promise(resolve => wx.showModal({ title: '通过申请', content: `确认授予 ${row.stationName} 驿站账号权限吗？`, success: resolve }));
      if (!answer.confirm) return;
    }
    if (!this.currentOwner(sequence) || this.data.busy || this.data.loading ||
        !this.data.rows.some(item => item._id === row._id)) return;
    this.setData({ busy: true, error: '' });
    try {
      await api.call('station', 'reviewApplication', { applicationId: row._id, status, reviewNote },
        { silent: true, redirectOnForbidden: false, isActive: () => this.currentOwner(sequence) });
      if (!this.currentOwner(sequence)) {
        if (!this._hidden && !this._closed && this.sequence === sequence) this.invalidateIdentity();
        return;
      }
      wx.showToast({ title: status === 'approved' ? '已通过' : '已拒绝', icon: 'success' });
      this.setData({ busy: false });
      await this.load(true);
    } catch (error) {
      if (this.currentOwner(sequence)) {
        this.setData({ busy: false, error: error.message || '审核结果待核对' });
        await this.load(true);
      } else if (!this._hidden && !this._closed && this.sequence === sequence) this.invalidateIdentity();
    }
  }
});
