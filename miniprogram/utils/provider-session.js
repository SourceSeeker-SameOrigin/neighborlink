function approved(app, userId, providerId, serviceCommunityId) {
  const user = app.globalData.user;
  const provider = app.globalData.provider;
  return Boolean(user?._id && user._id === userId && provider?._id &&
    provider.status === 'approved' && (!providerId || provider._id === providerId) &&
    (!serviceCommunityId || provider.communityId === serviceCommunityId));
}

module.exports = { approved };
