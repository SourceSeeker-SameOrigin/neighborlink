const api = require('../../utils/api');
const { uploadPhotos } = require('../../utils/media');
const { display } = require('../../utils/time');
function owner(user) {
  return user?._id ? JSON.stringify([user._id, user.communityId || '', (user.roles || []).slice().sort()]) : '';
}
Page({
  data: { missingRecord: false, loading: true, ready: false, busy: false, error: '', batch: null,
    localCleanupCount: 0 },
  onLoad(options = {}) {
    this.batchId = typeof options.id === 'string' ? options.id.trim() : '';
    this.setData({ missingRecord: !this.batchId, loading: !!this.batchId });
  },
  onShow() { this.visible = true; return this.load({ preserveMedia: true }); },
  clearContext() {
    this.read = (this.read || 0) + 1;
    this.context = null;
    this.setData({ ready: false, loading: false, batch: null, error: '', busy: !!this.operation });
  },
  onHide() {
    this.visible = false;
    if (this.operation?.stage !== 'media') this.operation = null;
    this.clearContext();
  },
  onUnload() { this.operation = null; this.onHide(); },
  current(context) {
    return !!(context && this.visible && context.read === this.read && context.batchId === this.batchId &&
      context.owner === owner(getApp().globalData.user));
  },
  cleanupKey(context) { return 'stationPhotoCleanup:' + context.owner + ':' + context.batchId; },
  pendingPhotos(context) {
    const saved = wx.getStorageSync(this.cleanupKey(context));
    return Array.isArray(saved) ? saved.filter(row => row && typeof row.itemId === 'string' &&
      typeof row.fileId === 'string') : [];
  },
  trackPhoto(request, fileId) {
    const pending = this.pendingPhotos(request).filter(row => row.fileId !== fileId);
    wx.setStorageSync(this.cleanupKey(request), [...pending, { itemId: request.itemId, fileId }]);
    if (this.current(this.context)) this.setData({ localCleanupCount: pending.length + 1 });
  },
  untrackPhoto(request, fileId) {
    const pending = this.pendingPhotos(request).filter(row => row.fileId !== fileId);
    wx.setStorageSync(this.cleanupKey(request), pending);
    if (this.current(this.context)) this.setData({ localCleanupCount: pending.length });
  },
  async cleanupPhoto(request, fileId) {
    if (!this.current(this.context) || this.context.owner !== request.owner ||
      this.context.batchId !== request.batchId) return;
    const context = this.context;
    try {
      const result = await api.call('station', 'cleanupDeliveryPhoto',
        { batchId: request.batchId, itemId: request.itemId, photoFileId: fileId },
        { loading: false, silent: true, redirectOnForbidden: false,
          isActive: () => this.current(context) });
      if (!this.current(context)) return;
      if (result?.cleaned || result?.retained) {
        try { this.untrackPhoto(request, fileId); }
        catch (_) { this.setData({ localCleanupCount: 0 }); }
      }
      else this.setData({ error: '照片清理结果待核对，请点击重试清理' });
    } catch (_) {
      if (this.current(context)) this.setData({ error: '照片清理未完成，请点击重试清理' });
    }
  },
  async load(options = {}) {
    if (!this.visible || !this.batchId) return;
    if (options.preserveMedia !== true) this.operation = null;
    this.clearContext();
    const read = this.read, batchId = this.batchId;
    let identity = owner(getApp().globalData.user);
    const live = () => this.visible && read === this.read && batchId === this.batchId;
    const current = () => live() && (!identity || identity === owner(getApp().globalData.user));
    this.setData({ loading: true });
    try {
      const user = await getApp().ensureSession();
      if (!live()) return;
      const resolvedOwner = owner(user);
      if (!resolvedOwner) throw Error('登录资料暂不可用，请重试');
      if (owner(getApp().globalData.user) !== resolvedOwner || (identity && identity !== resolvedOwner))
        throw Error('登录身份已变化，请重新加载');
      identity = resolvedOwner;
      if (this.operation && (this.operation.owner !== identity || this.operation.batchId !== batchId)) this.operation = null;
      const batch = await api.call('station', 'providerBatch', { batchId },
        { loading: false, silent: true, redirectOnForbidden: false, isActive: current });
      if (!live()) return;
      if (!current()) throw Error('登录身份已变化，请重新加载');
      if (!batch || batch._id !== batchId || !Array.isArray(batch.items)) throw Error('批次资料暂不可用，请重试');
      this.context = { owner: identity, batchId, read };
      this.setData({ ready: true, busy: !!this.operation, localCleanupCount: this.pendingPhotos(this.context).length,
        batch: { ...batch,
        items: batch.items.map(item => ({ ...item, atText: item.at ? display(item.at) : '' })) } });
    } catch (error) {
      if (live()) {
        this.operation = null;
        this.setData({ busy: false, error: identity && owner(getApp().globalData.user) !== identity
          ? '登录身份已变化，请重新加载' : error.message || '批次加载失败' });
      }
    } finally {
      if (live()) {
        this.setData({ loading: false }); await this.finishMedia();
      }
    }
  },
  allowed(request) {
    const batch = this.data.batch;
    if (!this.data.ready || this.data.loading || !this.current(this.context) ||
      this.context.owner !== request.owner || this.context.batchId !== request.batchId ||
      !batch || batch.status !== 'assigned') return false;
    if (request.kind === 'start') return !batch.startedAt;
    return !!(batch.startedAt && batch.items.some(item => item._id === request.itemId && item.status === 'pending'));
  },
  begin(kind, itemId) {
    if (!this.visible || !this.batchId || this.data.loading || this.data.busy || !this.data.ready) return null;
    if (!this.current(this.context)) { this.load(); return null; }
    const request = { ...this.context, kind, itemId, stage: 'choice' };
    if (!this.allowed(request)) return null;
    this.operation = request;
    this.setData({ busy: true, error: '' });
    return request;
  },
  active(request) { return this.operation === request && request.read === this.read && this.allowed(request); },
  async release(request) {
    if (this.operation !== request) return;
    this.operation = null;
    if (!this.visible) return;
    if (!this.current(this.context)) return this.load();
    this.setData({ busy: false });
  },
  requestOptions(request) { return { loading: false, silent: true, redirectOnForbidden: false, isActive: () => this.active(request) }; },
  async send(request, action, data = {}) {
    if (!this.active(request)) return;
    request.stage = 'submit';
    if (action === 'recordDelivery') request.recordAttempted = true;
    const result = await api.call('station', action, { batchId: request.batchId, ...data }, this.requestOptions(request));
    if (!this.active(request)) return;
    if (result?.status === 'skipped') wx.showToast({ title: '住户已撤回授权，已跳过', icon: 'none' });
    await this.load();
    return result;
  },
  async verifyRecordResult(request) {
    if (!request.recordAttempted || !this.active(request)) return;
    // A failed response can arrive after a successful write. Read the batch before allowing another action.
    await this.load();
    if (!this.data.ready || !this.current(this.context)) return;
    const item = this.data.batch?.items.find(row => row._id === request.itemId);
    if (item?.status === 'pending') this.setData({ error: '未查到本次登记结果，请核对后重试' });
    else if (!item) this.setData({ error: '门牌记录已变化，请重新加载' });
    if (request.fileId && item?.photoFileId === request.fileId) this.untrackPhoto(request, request.fileId);
    else if (request.fileId) await this.cleanupPhoto(request, request.fileId);
  },
  async retryCleanup() {
    if (this.data.busy || !this.current(this.context)) return;
    const context = this.context;
    this.setData({ busy: true, error: '' });
    try {
      for (const row of this.pendingPhotos(context)) {
        if (!this.current(context)) return;
        await this.cleanupPhoto({ ...context, itemId: row.itemId }, row.fileId);
      }
      if (!this.current(context)) return;
      await api.call('station', 'retryDeliveryPhotoCleanup', { batchId: context.batchId },
        { loading: false, silent: true, redirectOnForbidden: false,
          isActive: () => this.current(context) });
      if (this.current(context)) await this.load();
    } catch (_) {
      if (this.current(context)) this.setData({ error: '照片清理未完成，请点击重试清理' });
    } finally { if (this.current(context)) this.setData({ busy: false }); }
  },
  async start() {
    const request = this.begin('start');
    if (!request) return;
    try { await this.send(request, 'startBatch'); }
    catch (error) { if (this.active(request)) this.setData({ error: error.message || '开始配送失败' }); }
    finally { await this.release(request); }
  },
  async finishMedia() {
    const request = this.operation;
    if (!request || request.stage !== 'media' || !this.visible || this.data.loading) return;
    if (!this.allowed(request)) return this.release(request);
    if (!request.result) return;
    request.read = this.read;
    request.stage = 'submit';
    try {
      if (request.consentWithdrawn) {
        wx.showToast({ title: '住户已撤回授权，已跳过', icon: 'none' });
        await this.load();
        return;
      }
      if (request.result.error) throw request.result.error;
      const file = request.result.files?.[0];
      if (!file) throw Error('未取得配送照片，请重新拍照');
      request.fileId = file;
      const result = await this.send(request, 'recordDelivery', { itemId: request.itemId, status: 'delivered', photoFileId: file });
      if (result?.status === 'skipped') await this.cleanupPhoto(request, file);
      else if (result) this.untrackPhoto(request, file);
    } catch (error) {
      if (request.recordAttempted) await this.verifyRecordResult(request);
      else if (this.active(request) && !/cancel/i.test(error.errMsg || error.message || '')) this.setData({ error: error.message || '送达记录失败' });
    } finally { await this.release(request); }
  },
  async delivered(event) {
    const request = this.begin('delivered', event.currentTarget.dataset.id);
    if (!request) return;
    try {
      const consent = await api.call('station', 'checkDoorDeliveryConsent',
        { batchId: request.batchId, itemId: request.itemId }, this.requestOptions(request));
      if (!this.active(request)) return;
      if (!consent.allowed) {
        wx.showToast({ title: '住户已撤回授权，已跳过', icon: 'none' });
        await this.load();
        return;
      }
      request.stage = 'media';
      try {
        const files = await uploadPhotos('station/' + request.batchId, 1, { loading: false,
          beforeUpload: async () => {
            if (!this.active(request)) throw Error('页面状态已变化，请重新进入配送页');
            const latest = await api.call('station', 'checkDoorDeliveryConsent',
              { batchId: request.batchId, itemId: request.itemId }, this.requestOptions(request));
            if (!this.active(request)) throw Error('页面状态已变化，请重新进入配送页');
            if (!latest.allowed) {
              request.consentWithdrawn = true;
              throw Error('住户已撤回授权，已跳过');
            }
          } });
        if (files[0]) {
          try { this.trackPhoto(request, files[0]); }
          catch (_) {
            await this.cleanupPhoto(request, files[0]);
            throw Error('本机无法保存照片状态，请重新拍照');
          }
        }
        request.result = { files };
      }
      catch (error) { request.result = { error }; }
      if (this.operation === request && this.visible) await this.load({ preserveMedia: true });
    } catch (error) { if (this.active(request)) this.setData({ error: error.message || '送达记录失败' }); }
    finally { if (request.stage !== 'media') await this.release(request); }
  },
  async failed(event) {
    const request = this.begin('failed', event.currentTarget.dataset.id);
    if (!request) return;
    try {
      const answer = await new Promise((resolve, reject) => wx.showModal({ title: '标记未送达', editable: true,
        placeholderText: '填写原因（选填）', success: resolve, fail: reject }));
      if (!answer.confirm || !this.active(request)) return;
      await this.send(request, 'recordDelivery', { itemId: request.itemId, status: 'failed', reason: answer.content || '' });
    } catch (error) {
      if (request.recordAttempted) await this.verifyRecordResult(request);
      else if (this.active(request)) this.setData({ error: error.message || '更新结果失败' });
    }
    finally { await this.release(request); }
  }
});
