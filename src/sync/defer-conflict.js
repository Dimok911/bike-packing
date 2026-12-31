// A queued save or reconnect must not make a choice on the user's behalf.
export function deferConflict(meta, { saveSyncMeta, updateSyncUi }, localText) {
  meta.dirty = true;
  meta.conflictPaused = true;
  saveSyncMeta();
  updateSyncUi(pausedSyncMessage(localText));
}

export function pausedSyncMessage(localText) {
  return localText(
    "Sync paused. Select Sync to compare versions again.",
    "Синхронизация приостановлена. Нажмите «Синхр.», чтобы снова сравнить версии."
  );
}
