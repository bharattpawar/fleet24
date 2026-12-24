const done = async () => {};
module.exports = {
  AndroidHaptics: { Virtual_Key: 'virtual-key', Clock_Tick: 'clock-tick', Confirm: 'confirm', Reject: 'reject' },
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning' },
  performAndroidHapticsAsync: done, impactAsync: done, selectionAsync: done, notificationAsync: done,
};
