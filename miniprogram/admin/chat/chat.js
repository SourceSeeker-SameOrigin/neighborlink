const api = require('../../utils/api');
const { display } = require('../../utils/time');

function emptyView() {
  return { messages: [], lastId: '', hasMore: false, auditConfirmed: false, pageError: '' };
}

function networkFailure(error) {
  return error.code === 'E_NETWORK' || (!error.code && /network|timeout|网络|超时/i.test(error.errMsg || error.message || ''));
}

Page({
  data: { ...emptyView(), loading: false, error: '' },
  onLoad(options) {
    this.caseType = options.caseType || 'complaint';
    this.orderId = options.orderId || '';
    this.reportId = options.reportId || '';
  },
  onShow() { this.inactive = false; return this.load(); },
  onHide() {
    this.inactive = true;
    this.ownerId = '';
    this.ownerCommunityId = '';
    this.setData({ ...emptyView(), loading: false, error: '' });
  },
  onUnload() { this.onHide(); },
  authorized() {
    const user = getApp().globalData.user;
    return !this.inactive && !!this.ownerId && user?._id === this.ownerId &&
      user?.communityId === this.ownerCommunityId && user.roles?.includes('admin') &&
      this.data.auditConfirmed;
  },
  invalidate() {
    this.loadSequence = (this.loadSequence || 0) + 1;
    this.ownerId = '';
    this.ownerCommunityId = '';
    this.setData({ ...emptyView(), loading: false, error: '登录身份已变化，请重新加载' });
  },
  load() { return this.read(false); },
  loadMore() { return this.read(true); },
  scopeMatches(user) {
    const current = getApp().globalData.user;
    return Boolean(user?._id && user.roles?.includes('admin') &&
      current?._id === user._id && current.communityId === user.communityId &&
      current.roles?.includes('admin'));
  },
  async read(append) {
    if (this.inactive || (append && (this.data.loading || !this.data.hasMore))) return;
    if (append && !this.authorized()) return this.invalidate();
    const sequence = this.loadSequence = (this.loadSequence || 0) + 1;
    let ownerId = append ? this.ownerId : '', user;
    const visit = () => !this.inactive && sequence === this.loadSequence;
    const isActive = () => visit() && (!ownerId || this.scopeMatches(user));
    const afterId = append ? this.data.lastId : '';
    if (!append) { this.ownerId = ''; this.ownerCommunityId = ''; }
    this.setData({ ...(append ? {} : emptyView()), loading: true, error: '', pageError: '' });
    try {
      user = await getApp().ensureSession();
      if (!visit()) return;
      if (!this.scopeMatches(user)) { this.invalidate(); return; }
      ownerId = user._id;
      const result = await api.call('chat', 'adminPull', { caseType: this.caseType,
        ...(this.orderId ? { orderId: this.orderId } : {}), ...(this.reportId ? { reportId: this.reportId } : {}),
        ...(append ? { afterId } : {}) }, { loading: false, silent: true, isActive, redirectOnForbidden: false });
      if (!isActive()) { if (visit()) this.invalidate(); return; }
      if (result.hasMore && (!result.lastId || result.lastId <= afterId)) throw new Error('消息分页位置异常，请刷新重试');
      const byId = new Map((append ? this.data.messages : []).map(item => [item._id, item]));
      for (const item of result.list) {
        byId.set(item._id, { ...item, timeText: display(item.createdAt),
          contentText: item.content || (item.type === 'image' ? (item.status === 'pending' ? '图片审核中' : '图片') : '') });
      }
      // adminPull can include the reported message ahead of its chronological page.
      const messages = [...byId.values()].sort((a, b) => a._id.localeCompare(b._id));
      this.ownerId = ownerId;
      this.ownerCommunityId = user.communityId;
      this.setData({ auditConfirmed: true, messages, lastId: result.lastId || '', hasMore: !!result.hasMore });
    } catch (error) {
      if (!isActive()) { if (visit()) this.invalidate(); return; }
      const message = error.message || '聊天记录读取失败，请重试';
      if (append && networkFailure(error)) this.setData({ pageError: message });
      else { this.ownerId = ''; this.setData({ ...emptyView(), error: message }); }
    } finally {
      if (isActive()) this.setData({ loading: false });
      else if (visit() && user && !this.scopeMatches(user)) this.invalidate();
    }
  },
  preview(event) {
    const url = event.currentTarget.dataset.url;
    if (!this.authorized()) return this.invalidate();
    if (!url || !this.data.messages.some(item => item.fileId === url)) return;
    const sequence = this.loadSequence;
    const previewSequence = this.previewSequence = (this.previewSequence || 0) + 1;
    return require('../../utils/media-links').preview({ current: url, urls: [url] },
      () => previewSequence === this.previewSequence && this.authorized() &&
        sequence === this.loadSequence && this.data.messages.some(item => item.fileId === url));
  }
});
