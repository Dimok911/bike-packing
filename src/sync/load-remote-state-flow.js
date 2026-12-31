import { STARTUP_CACHE_INTEGRITY_VERSION } from "./list-freshness.js";
import { layoutEntityRepairBaseState } from "../state/layout-entity-isolation.js";
import { deferConflict } from "./defer-conflict.js";

export function startupCacheAllowsEntityChanges(syncMeta) {
  return Number(syncMeta?.cacheIntegrityVersion) === STARTUP_CACHE_INTEGRITY_VERSION;
}

export async function persistRecoveredLayoutQuantityMigration({ remoteState, runtime, dependencies }) {
  if (!dependencies.layoutItemQuantityMigrationRecovered?.(remoteState)) return false;
  runtime.syncMeta.dirty = true;
  runtime.syncMeta.localUpdatedAt = dependencies.nowIso();
  dependencies.saveSyncMeta();
  await dependencies.saveRemoteState({ notify: false, forceOverwrite: true });
  return true;
}

export async function loadRemoteStateFlow({ runtime, dependencies }, { notifyDirtySave = false, preferredLayout = null, stale = null } = {}) {
  const state = runtime.state;
  const syncMeta = runtime.syncMeta;
  const {
    applyConflictChoices,
    applyRemoteState,
    askConfirmDialog,
    askConflictResolution,
    blockRemoteIntegrityFailureIfNeeded,
    canUseCachedStartupState,
    canLocalStateOverrideRemote,
    canSeedEmptyRemoteFromLocal,
    clearStaleDirtyFlagIfNoLocalChanges,
    cloneStateForSync,
    createEmptyUserState,
    fetchRemoteListFreshnessRecord,
    fetchRemoteStateRecord,
    filterAutoResolvedMergeConflicts,
    hasLocalSavedState,
    hasLocalSyncChanges = () => false,
    isForeignLocalSyncState,
    isMeaningfulPackingState,
    isNetworkError,
    isPublicLayoutContext,
    isSharedListLinkRoute,
    isSuspiciousEmptyPackingState,
    isTemporaryServerStorageError,
    isTimeoutError,
    layoutItemQuantityMigrationRecovered,
    loadBaseState,
    currentPackingListId,
    mergeStateFromBase,
    normalizeRemoteState,
    nowIso,
    offerPendingGuestLoginHandoffAfterRemoteLoad = async () => false,
    remoteUpdatedAt,
    rememberCurrentSyncAccount,
    rememberRemoteIntegrityMeta,
    renderInitialLocalFallbackIfNeeded,
    renderPreservingPackingScroll,
    repairPrivateMojibakeLayoutNames,
    replaceState,
    sameJson,
    saveActivePackingListId,
    saveBaseState,
    saveRemoteState,
    saveSyncMeta,
    serializeState,
    serverChangedSinceLastSync,
    setLayoutLoadProgress,
    setLayoutLoadStatus,
    setPersonalLayoutsLoadedStatus,
    showToast,
    stateIntegrityMetaFromResponse,
    statePrivateLayoutCount,
    shouldSeedNewAccountDemoLayout = () => false,
    timeValue,
    tryApplyRemoteEntityChanges,
    updateSyncUi
  } = dependencies;
  const localText = dependencies.localText || ((en, ru) => runtime.uiLanguage === "en" ? en : ru);
  const applyRemoteStateAndOfferGuestHandoff = async (
    remoteState,
    updatedAt,
    integrityMeta,
    rawPayload,
    options = {}
  ) => {
    const deferRender = shouldSeedNewAccountDemoLayout(remoteState);
    const applied = applyRemoteState(remoteState, updatedAt, integrityMeta, rawPayload, {
      ...options,
      deferRender
    });
    if (!applied) return false;
    await persistRecoveredLayoutQuantityMigration({ remoteState, runtime, dependencies });
    const handled = await offerPendingGuestLoginHandoffAfterRemoteLoad();
    if (deferRender && !handled) {
      renderPreservingPackingScroll();
    }
    return applied;
  };
  if (!runtime.currentUser) return;
  if (syncMeta.conflictPaused && !runtime.initialRemoteLoadPending && !notifyDirtySave) return;
  if (isSharedListLinkRoute()) return;
  if (isPublicLayoutContext()) {
    runtime.appUnlocked = true;
    renderInitialLocalFallbackIfNeeded();
    updateSyncUi();
    return;
  }
  if (runtime.initialRemoteLoadPending || !runtime.remoteRefreshInFlight) {
    setLayoutLoadStatus(
      "loading",
      runtime.initialRemoteLoadPending
        ? localText("Loading personal layouts...", "Загружаю личные укладки...")
        : localText("Checking personal layouts...", "Проверяю личные укладки...")
    );
  }
  clearStaleDirtyFlagIfNoLocalChanges();
  try {
    const startupListId = typeof currentPackingListId === "function" ? currentPackingListId() : "";
    if (
      runtime.initialRemoteLoadPending &&
      fetchRemoteListFreshnessRecord &&
      startupListId
    ) {
      try {
        const freshness = await fetchRemoteListFreshnessRecord(startupListId);
        const accountMatches = isForeignLocalSyncState ? !isForeignLocalSyncState() : true;
        const hasLocalStateForStartup = hasLocalSavedState();
        const pendingLocalChanges = hasLocalSyncChanges();
        if (!pendingLocalChanges && canUseCachedStartupState?.({
          accountMatches,
          currentListId: startupListId,
          hasLocalState: hasLocalStateForStartup,
          localState: state,
          remoteFreshness: freshness,
          syncMeta
        })) {
          syncMeta.dirty = false;
          syncMeta.serverUpdatedAt = freshness.serverUpdatedAt || freshness.updatedAt || syncMeta.serverUpdatedAt || null;
          syncMeta.localUpdatedAt = syncMeta.localUpdatedAt || syncMeta.serverUpdatedAt;
          syncMeta.lastSyncedLocalUpdatedAt = syncMeta.localUpdatedAt;
          syncMeta.listId = startupListId;
          rememberRemoteIntegrityMeta(freshness);
          rememberCurrentSyncAccount();
          saveBaseState(serializeState({ forSync: true }));
          saveSyncMeta();
          repairPrivateMojibakeLayoutNames();
          runtime.appUnlocked = true;
          runtime.initialRemoteLoadPending = false;
          renderPreservingPackingScroll();
          await offerPendingGuestLoginHandoffAfterRemoteLoad();
          setPersonalLayoutsLoadedStatus();
          await dependencies.verifyLocalHistoryFromServer?.(startupListId);
          updateSyncUi();
          return;
        }
        if (
          accountMatches &&
          !pendingLocalChanges &&
          hasLocalStateForStartup &&
          !syncMeta.dirty &&
          startupCacheAllowsEntityChanges(syncMeta) &&
          tryApplyRemoteEntityChanges
        ) {
          try {
            const changesResult = await tryApplyRemoteEntityChanges(startupListId, freshness, { preferredLayout });
            if (changesResult?.applied) {
              await offerPendingGuestLoginHandoffAfterRemoteLoad();
              return;
            }
            console.info("[bike-packing] Startup entity changes feed fell back to full state refresh", {
              listId: startupListId,
              reason: changesResult?.reason || "not-applied"
            });
          } catch (error) {
            console.info("[bike-packing] Startup entity changes feed failed; falling back to full state refresh", {
              listId: startupListId,
              status: error?.status || null,
              message: error?.message || String(error || "")
            });
          }
        }
      } catch {
        // Older API processes do not have the lightweight endpoint; fall back
        // to the full state load so startup stays compatible during deploys.
      }
    }
    let data = await fetchRemoteStateRecord();
    if (stale?.()) return;
    let record = data.record;
    let remoteState = normalizeRemoteState(record?.payload);
    if (!remoteState && data.source === "list") {
      saveActivePackingListId("");
      setLayoutLoadProgress({
        loaded: 0,
        total: null,
        prefix: localText("Requesting personal layouts again", "Повторно запрашиваю личные укладки")
      });
      data = await fetchRemoteStateRecord();
      if (stale?.()) return;
      record = data.record;
      remoteState = normalizeRemoteState(record?.payload);
    }
    const remoteLayoutCount = statePrivateLayoutCount(remoteState);
    if (remoteState) {
      setLayoutLoadProgress({
        loaded: remoteLayoutCount,
        total: remoteLayoutCount,
        prefix: localText("Personal layouts received", "Личные укладки получены")
      });
    }
    const remoteIntegrityMeta = stateIntegrityMetaFromResponse(record, data);
    const remoteRawPayload = record?.payload || data?.payload || data?.state || null;
    if (blockRemoteIntegrityFailureIfNeeded(remoteState, remoteIntegrityMeta, remoteRawPayload)) return;
    if (remoteState) dependencies.reconcileLocalHistoryWithConfirmedState?.(remoteState);
    if (remoteState) syncMeta.cacheIntegrityVersion = STARTUP_CACHE_INTEGRITY_VERSION;
    const serverTimeText = remoteUpdatedAt(record);
    const serverTime = timeValue(serverTimeText);
    const localTime = timeValue(syncMeta.localUpdatedAt);
    const isInitialRemotePull = runtime.initialRemoteLoadPending;
    const hasSavedLocalStateNow = hasLocalSavedState();
    const localStateCanOverrideRemote = canLocalStateOverrideRemote();
    const localStateIsNonAuthoritative = hasSavedLocalStateNow && !localStateCanOverrideRemote;
    const hasFreshLocalDirtyState = syncMeta.dirty && localStateCanOverrideRemote && Boolean(localTime) && (!serverTime || localTime > serverTime);
    const shouldPreferLocalDirtyState = syncMeta.dirty && localStateCanOverrideRemote && (
      hasFreshLocalDirtyState ||
      isInitialRemotePull ||
      (!isInitialRemotePull && !syncMeta.serverUpdatedAt)
    );
    const rememberLoadedRemoteRecordMeta = () => {
      if (!record) return;
      rememberRemoteIntegrityMeta(record, remoteIntegrityMeta, data);
      syncMeta.serverUpdatedAt = serverTimeText || syncMeta.serverUpdatedAt || null;
      rememberCurrentSyncAccount();
      saveSyncMeta();
    };
    if (!remoteState) rememberLoadedRemoteRecordMeta();
    if (!remoteState) {
      if (canSeedEmptyRemoteFromLocal()) {
        if (isSuspiciousEmptyPackingState(state)) {
          runtime.appUnlocked = true;
          syncMeta.dirty = false;
          saveSyncMeta();
          const handled = await offerPendingGuestLoginHandoffAfterRemoteLoad();
          if (handled) return;
          renderInitialLocalFallbackIfNeeded();
          updateSyncUi(localText(
            "The server is empty · the empty local layout was not sent",
            "На сервере пусто · локальная пустая укладка не отправлена"
          ));
          return;
        }
        runtime.appUnlocked = true;
        renderInitialLocalFallbackIfNeeded();
        updateSyncUi(localText(
          "The server is empty · saving local changes...",
          "На сервере пока пусто · сохраняю локальные изменения..."
        ));
        syncMeta.dirty = true;
        syncMeta.localUpdatedAt = syncMeta.localUpdatedAt || nowIso();
        saveSyncMeta();
        await saveRemoteState({ notify: notifyDirtySave, preferServerOnConflict: !localStateCanOverrideRemote });
        await offerPendingGuestLoginHandoffAfterRemoteLoad();
        return;
      }
      replaceState(createEmptyUserState());
      syncMeta.dirty = false;
      saveSyncMeta();
      runtime.initialRemoteLoadPending = false;
      runtime.appUnlocked = true;
      const handled = await offerPendingGuestLoginHandoffAfterRemoteLoad();
      if (handled) return;
      renderPreservingPackingScroll();
      syncMeta.dirty = true;
      saveSyncMeta();
      updateSyncUi(localText("The server is empty · sending local data...", "На сервере пока пусто · отправляю локальные данные..."));
      await saveRemoteState({ preferServerOnConflict: true });
      return;
    }

    const localSnapshot = serializeState({ forSync: true });
    const remoteSnapshot = cloneStateForSync(remoteState, { forSync: true });
    const equivalent = state.taskBoardId
      ? sameJson(localSnapshot, remoteSnapshot)
      : JSON.stringify(localSnapshot) === JSON.stringify(remoteSnapshot);
    if (!equivalent) {
      if (isSuspiciousEmptyPackingState(state) && isMeaningfulPackingState(remoteState)) {
        await applyRemoteStateAndOfferGuestHandoff(remoteState, serverTimeText, remoteIntegrityMeta, remoteRawPayload, { preferredLayout });
        if (notifyDirtySave) showToast(localText(
          "The recovered version was loaded from the server.",
          "Загружена восстановленная версия с сервера."
        ), "success");
        return;
      }
      if ((isInitialRemotePull || localStateIsNonAuthoritative) && !localStateCanOverrideRemote && isMeaningfulPackingState(remoteState)) {
        await applyRemoteStateAndOfferGuestHandoff(remoteState, serverTimeText, remoteIntegrityMeta, remoteRawPayload, { allowDestructive: true, preferredLayout });
        return;
      }
      if (!syncMeta.dirty) {
        await applyRemoteStateAndOfferGuestHandoff(remoteState, serverTimeText, remoteIntegrityMeta, remoteRawPayload, { allowDestructive: true, preferredLayout });
        return;
      }
      const baseState = loadBaseState();
      if (!syncMeta.conflictPaused && (baseState || !state.taskBoardId) &&
          (shouldPreferLocalDirtyState || (!isInitialRemotePull && !serverChangedSinceLastSync(serverTime) && localTime >= serverTime))) {
        runtime.appUnlocked = true;
        renderInitialLocalFallbackIfNeeded();
        updateSyncUi(localText("Local changes are newer · sending to the server...", "Локальные изменения новее · отправляю на сервер..."));
        await saveRemoteState({ notify: notifyDirtySave });
        return;
      }
      const localState = serializeState();
      const mergeResult = mergeStateFromBase(baseState, localState, remoteState);
      if (mergeResult?.merged) {
        mergeResult.conflicts = filterAutoResolvedMergeConflicts(mergeResult.conflicts, {
          baseState,
          localState,
          remoteState,
          valuesEqual: sameJson
        });
      }
      if (mergeResult.merged && !mergeResult.conflicts.length && !syncMeta.conflictPaused) {
        replaceState(mergeResult.merged);
        syncMeta.dirty = true;
        syncMeta.localUpdatedAt = nowIso();
        saveSyncMeta();
        runtime.appUnlocked = true;
        runtime.initialRemoteLoadPending = false;
        renderPreservingPackingScroll();
        updateSyncUi(localText("Changes merged · sending to the server...", "Изменения объединены · отправляю на сервер..."));
        await saveRemoteState({ notify: notifyDirtySave });
        return;
      }
      if (!mergeResult.merged || !mergeResult.conflicts.length) {
        runtime.appUnlocked = true;
        renderInitialLocalFallbackIfNeeded();
        updateSyncUi(localText("Different layout versions were found...", "Найдены разные версии укладки..."));
        const useServer = await askConfirmDialog({
          distinguishDismissal: true,
          title: localText("There are conflicting changes", "Есть конфликты изменений"),
          text: localText(
            "The local and server versions differ. Loading the server version replaces local edits. Keeping the local version sends it to the server. Close to decide later.",
            "Версии в браузере и на сервере различаются. Загрузка с сервера заменит местные правки. Если оставить локальную версию, она отправится на сервер. Закройте окно, чтобы решить позже."
          ),
          okText: localText("Load server version", "Загрузить серверную"),
          cancelText: localText("Keep local", "Оставить локальную")
        });
        if (runtime.syncMeta !== syncMeta) return;
        if (useServer !== true && useServer !== false) return deferConflict(syncMeta, dependencies, localText);
        if (useServer) {
          await applyRemoteStateAndOfferGuestHandoff(remoteState, serverTimeText, remoteIntegrityMeta, remoteRawPayload, { preferredLayout });
          return;
        }
        delete syncMeta.conflictPaused;
        syncMeta.dirty = true;
        rememberLoadedRemoteRecordMeta();
        await saveRemoteState({ notify: notifyDirtySave });
        return;
      }
      runtime.appUnlocked = true;
      renderInitialLocalFallbackIfNeeded();
      updateSyncUi(localText("There are conflicting changes...", "Есть конфликты изменений..."));
      const resolution = await askConflictResolution(mergeResult.conflicts);
      if (runtime.syncMeta !== syncMeta) return;
      if (resolution === "server") {
        await applyRemoteStateAndOfferGuestHandoff(remoteState, serverTimeText, remoteIntegrityMeta, remoteRawPayload, { allowDestructive: true, preferredLayout });
        return;
      }
      if (resolution === "cancel") return deferConflict(syncMeta, dependencies, localText);
      delete syncMeta.conflictPaused;
      applyConflictChoices(mergeResult.merged, mergeResult.conflicts, resolution);
      replaceState(mergeResult.merged);
      syncMeta.dirty = true;
      syncMeta.localUpdatedAt = nowIso();
      saveSyncMeta();
      runtime.initialRemoteLoadPending = false;
      renderPreservingPackingScroll();
      updateSyncUi(localText("Conflicts merged · sending to the server...", "Конфликты объединены · отправляю на сервер..."));
      await saveRemoteState({ notify: notifyDirtySave });
      return;
    }

    if (layoutEntityRepairBaseState(remoteState)) {
      // Equal normalized states do not prove the migration exists remotely.
      // Keep the actual remote baseline so all new pouch records are sent.
      await applyRemoteStateAndOfferGuestHandoff(remoteState, serverTimeText, remoteIntegrityMeta, remoteRawPayload, { preferredLayout });
      return;
    }

    if (layoutItemQuantityMigrationRecovered?.(remoteState)) {
      rememberLoadedRemoteRecordMeta();
      await persistRecoveredLayoutQuantityMigration({ remoteState, runtime, dependencies });
    }

    delete syncMeta.conflictPaused;
    syncMeta.dirty = false;
    syncMeta.serverUpdatedAt = serverTimeText || null;
    syncMeta.localUpdatedAt = syncMeta.localUpdatedAt || syncMeta.serverUpdatedAt;
    syncMeta.lastSyncedLocalUpdatedAt = syncMeta.localUpdatedAt;
    rememberRemoteIntegrityMeta(record, remoteIntegrityMeta, data);
    rememberCurrentSyncAccount();
    saveBaseState(serializeState({ forSync: true }));
    saveSyncMeta();
    repairPrivateMojibakeLayoutNames();
    runtime.appUnlocked = true;
    const shouldRenderInitialState = runtime.initialRemoteLoadPending;
    if (runtime.initialRemoteLoadPending) {
      runtime.initialRemoteLoadPending = false;
    }
    const handled = await offerPendingGuestLoginHandoffAfterRemoteLoad();
    if (shouldRenderInitialState && !handled) {
      renderPreservingPackingScroll();
    }
    setPersonalLayoutsLoadedStatus();
    updateSyncUi();
  } catch (error) {
    if (isTemporaryServerStorageError(error)) {
      runtime.appUnlocked = true;
      renderInitialLocalFallbackIfNeeded();
      setLayoutLoadStatus("warning", localText(
        "Sync is temporarily unavailable; the local layout is shown",
        "Синхронизация временно недоступна, показана локальная укладка"
      ));
      updateSyncUi(localText(
        "Server sync is temporarily unavailable · the local layout is available",
        "Серверная синхронизация временно недоступна · локальная укладка доступна"
      ));
      return;
    }
    if (isTimeoutError(error)) {
      runtime.appUnlocked = true;
      renderInitialLocalFallbackIfNeeded();
      setLayoutLoadStatus("warning", localText(
        "The server is taking too long to respond; the local layout is shown",
        "Сервер долго отвечает, показана локальная укладка"
      ));
      updateSyncUi(localText(
        "The server is taking too long to respond · the local layout is available",
        "Сервер долго отвечает · локальная укладка доступна"
      ));
      return;
    }
    if (isNetworkError(error)) {
      runtime.appUnlocked = true;
      renderInitialLocalFallbackIfNeeded();
      setLayoutLoadStatus("warning", localText("Offline: the local layout is shown", "Офлайн: показана локальная укладка"));
      updateSyncUi(localText("Offline · the local layout is available", "Офлайн · локальная укладка доступна"));
      return;
    }
    runtime.appUnlocked = true;
    renderInitialLocalFallbackIfNeeded();
    setLayoutLoadStatus("error", localText(
      `Could not load personal layouts: ${error.message}`,
      `Не удалось загрузить личные укладки: ${error.message}`
    ));
    updateSyncUi(localText(`Server unavailable: ${error.message}`, `Сервер недоступен: ${error.message}`));
  }
}

