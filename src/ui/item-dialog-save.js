import { normalizeStockQuantity, setItemStockLocations } from "../state/item-stock.js";
import { applyNoteFields } from "./rich-note-content.js";
import { isTaskLayout } from "../state/task-layout.js";

function saveItemNote(item, textarea, layoutId) {
  const previous = item.note;
  applyNoteFields(item,textarea);
  if (!isTaskLayout(layoutId)) return;
  // A textarea exposes LF even when a Trello description originally had CRLF.
  const text = textarea.value;
  item.note = typeof previous === "string" && previous.replace(/\r\n?/g,"\n") === text ? previous : text;
}

export const NEW_ITEM_PLACEMENT_PICKER_MODE = "item-new-placement";

export function itemDialogContainerPickerMode(editingItemId = "") {
  return editingItemId ? "item" : NEW_ITEM_PLACEMENT_PICKER_MODE;
}

export function isNewItemPlacementPickerMode(mode = "") {
  return mode === NEW_ITEM_PLACEMENT_PICKER_MODE;
}

export function itemDialogTargetLayoutFromPicker({
  currentLayoutId = "",
  mode = "",
  pickerLayoutId = ""
} = {}) {
  return isNewItemPlacementPickerMode(mode) && pickerLayoutId
    ? pickerLayoutId
    : currentLayoutId;
}

export function saveRootContainerDialogAction({
  applyRootContainerDialogParent = () => false,
  applyRootContainerDialogPhotoDraft = () => {},
  applyRootContainerDialogPlacement = () => false,
  applyRootContainerDimensions = () => {},
  changedAt = "",
  closeDialogWithoutRestoringFocus = () => {},
  currentCreateMeta = () => ({}),
  createRootContainerId = () => `container-${Date.now()}`,
  defaultRootContainerLocation = () => "",
  editingRootContainerId = "",
  getRootContainerSelectedCategories = () => [],
  getPublishedEditLayoutId = () => "",
  hasContainerDimensions = () => false,
  markRecordActivePublicCatalog = () => {},
  normalizeContainerColor = (value) => value,
  parseVolumeInput = () => 0,
  parseWeightInput = () => 0,
  placeCreatedRootContainer = () => false,
  readRootContainerDialogDimensions = () => ({}),
  refs,
  render = () => {},
  requireUsageCapacity = () => true,
  restoreAdminPublishedLayoutContext = () => {},
  rootContainerDialogPhotoDraft = null,
  saveLayoutMutation = () => {},
  state,
  touchContainer = () => {}
} = {}) {
  if (refs.saveRootContainerBtn.disabled) return;
  const name = refs.rootContainerName.value.trim();
  if (!name) return;
  const container = editingRootContainerId ? state.containers[editingRootContainerId] : null;
  if (editingRootContainerId && !container) return;
  if (!container && !requireUsageCapacity("containers")) return;
  const dimensions = readRootContainerDialogDimensions();
  const selectedCategories = getRootContainerSelectedCategories();
  if (!container) {
    const id = createRootContainerId();
    state.containers[id] = {
      id,
      name,
      parentId: null,
      childIds: [],
      itemIds: [],
      order: [],
      weight: parseWeightInput(refs.rootContainerWeight.value),
      volume: parseVolumeInput(refs.rootContainerVolume.value),
      color: normalizeContainerColor(refs.rootContainerColor?.value),
      category: selectedCategories[0] || "",
      categories: selectedCategories,
      ...(hasContainerDimensions(dimensions) ? { dimensions } : {}),
      location: refs.rootContainerLocation.value || defaultRootContainerLocation(state),
      note: refs.rootContainerNote.value.trim(),
      nestable: Boolean(refs.rootContainerNestable?.checked),
      photos: rootContainerDialogPhotoDraft?.photos ? [...rootContainerDialogPhotoDraft.photos] : [],
      ...currentCreateMeta(changedAt)
    };
    applyNoteFields(state.containers[id], refs.rootContainerNote);
    markRecordActivePublicCatalog(state.containers[id]);
    placeCreatedRootContainer(id, changedAt);
    const dialogCloseSettled = closeDialogWithoutRestoringFocus(refs.rootContainerDialog);
    const layoutId = getPublishedEditLayoutId();
    restoreAdminPublishedLayoutContext(layoutId);
    saveLayoutMutation(layoutId, { publishDelay: 500 });
    render();
    return { created: true, dialogCloseSettled, id, type: "container" };
  }
  container.name = name;
  container.weight = parseWeightInput(refs.rootContainerWeight.value);
  container.volume = parseVolumeInput(refs.rootContainerVolume.value);
  container.color = normalizeContainerColor(refs.rootContainerColor?.value);
  container.category = selectedCategories[0] || "";
  container.categories = selectedCategories;
  applyRootContainerDimensions(container, dimensions);
  container.location = refs.rootContainerLocation.value || defaultRootContainerLocation(state);
  applyNoteFields(container, refs.rootContainerNote);
  container.nestable = Boolean(refs.rootContainerNestable?.checked);
  applyRootContainerDialogPhotoDraft(container, changedAt);
  markRecordActivePublicCatalog(container);
  touchContainer(container.id, changedAt);
  applyRootContainerDialogParent(changedAt);
  applyRootContainerDialogPlacement();
  const dialogCloseSettled = closeDialogWithoutRestoringFocus(refs.rootContainerDialog);
  const layoutId = getPublishedEditLayoutId();
  restoreAdminPublishedLayoutContext(layoutId);
  saveLayoutMutation(layoutId, { publishDelay: 500 });
  render();
  return { created: false, dialogCloseSettled, id: container.id, type: "container" };
}

export function saveItemDialogAction({
  applyItemAvailabilityStatus = () => false,
  applyItemDimensions = () => {},
  applyItemDialogPhotoDraft = () => {},
  applyLayoutArrangement = () => {},
  changedAt = "",
  cleanupEmptyContainersInLayoutArrangement = () => {},
  closeDialogWithoutRestoringFocus = () => {},
  currentEditMeta = () => ({}),
  createItemId = () => `item-${Date.now()}`,
  editingItemId = "",
  getDialogSelectedCategories = () => [],
  getItemContainerIdInLayout = () => "",
  getPublishedEditLayoutId = () => "",
  hasItemDimensions = () => false,
  itemDialogPhotoDraft = null,
  itemDialogTargetLayoutId = "",
  markRecordActivePublicCatalog = () => {},
  normalizeItemColor = (value) => String(value || "").trim(),
  normalizeItemAvailabilityStatus = () => "available",
  parseWeightInput = () => 0,
  placeExistingItemInLayout = () => false,
  placementFailedText = "Could not add the item to this layout.",
  readItemDialogDimensions = () => ({}),
  readItemDialogQuantity = () => 1,
  readItemStockLocations = null,
  refs,
  removeItemFromLayoutArrangement = () => {},
  render = () => {},
  requireUsageCapacity = () => true,
  restoreAdminPublishedLayoutContext = () => {},
  saveLayoutMutation = () => {},
  setLayoutItemQuantity = () => false,
  showToast = () => {},
  state,
  touchItem = () => {},
  touchLayout = () => {},
  unavailablePlacementText = "This item is unavailable and cannot be added to a layout."
} = {}) {
  if (refs.saveItemBtn.disabled) return;
  const name = refs.itemName.value.trim();
  if (!name) return;
  const containerId = refs.itemContainer.value;
  const layoutId = itemDialogTargetLayoutId || getPublishedEditLayoutId();
  const layout = state.layouts?.[layoutId];
  const selectedCategories = getDialogSelectedCategories();
  const dimensions = readItemDialogDimensions();
  const availabilityStatus = normalizeItemAvailabilityStatus(refs.itemAvailabilityStatus?.value);
  const itemIsUnavailable = availabilityStatus !== "available";
  const placementQuantity = readItemDialogQuantity();
  let savedItemId = editingItemId || "";
  let created = false;

  if (editingItemId) {
    const item = state.items[editingItemId];
    const previousContainerId = getItemContainerIdInLayout(layout, editingItemId);
    item.name = name;
    item.weight = parseWeightInput(refs.itemWeight.value);
    item.quantity = 1;
    if (refs.itemStockQuantity && !refs.itemStockQuantity.disabled) item.stockQuantity = normalizeStockQuantity(refs.itemStockQuantity.value);
    item.color = normalizeItemColor(refs.itemColor?.value);
    applyItemDimensions(item, dimensions);
    item.location = refs.itemLocation.value;
    if (readItemStockLocations && !refs.itemStockQuantity?.disabled) setItemStockLocations(item, readItemStockLocations());
    item.categories = selectedCategories;
    item.category = selectedCategories[0] || "";
    saveItemNote(item, refs.itemNote, layoutId);
    applyItemAvailabilityStatus(item, availabilityStatus);
    applyItemDialogPhotoDraft(item, changedAt);
    markRecordActivePublicCatalog(item, layoutId);
    touchItem(editingItemId, changedAt);
    if (previousContainerId !== containerId) {
      closeDialogWithoutRestoringFocus(refs.dialog);
      if (containerId) {
        if (itemIsUnavailable) {
          showToast(unavailablePlacementText, "warning");
          return;
        }
        if (!placeExistingItemInLayout(editingItemId, containerId, layoutId, { changedAt })) {
          showToast(placementFailedText, "error");
          return;
        }
        setLayoutItemQuantity(layout, editingItemId, placementQuantity);
        touchLayout(layoutId, changedAt);
        restoreAdminPublishedLayoutContext(layoutId);
        saveLayoutMutation(layoutId);
        render();
        return;
      }
      removeItemFromLayoutArrangement(layout, editingItemId);
      cleanupEmptyContainersInLayoutArrangement(layout, previousContainerId);
      touchLayout(layoutId, changedAt);
      if (layoutId === state.activeLayoutId) applyLayoutArrangement(layoutId);
      restoreAdminPublishedLayoutContext(layoutId);
      saveLayoutMutation(layoutId);
      render();
      return;
    }
    if (containerId && setLayoutItemQuantity(layout, editingItemId, placementQuantity)) {
      touchLayout(layoutId, changedAt);
    }
  } else {
    if (!requireUsageCapacity("items")) return;
    const id = createItemId();
    savedItemId = id;
    created = true;
    state.items[id] = {
      id,
      name,
      weight: parseWeightInput(refs.itemWeight.value),
      quantity: 1,
      stockQuantity: normalizeStockQuantity(refs.itemStockQuantity?.value),
      color: normalizeItemColor(refs.itemColor?.value),
      ...(hasItemDimensions(dimensions) ? { dimensions } : {}),
      location: refs.itemLocation.value,
      category: selectedCategories[0] || "",
      categories: selectedCategories,
      containerId: "",
      note: refs.itemNote.value.trim(),
      photos: itemDialogPhotoDraft?.photos ? [...itemDialogPhotoDraft.photos] : [],
      ...currentEditMeta(changedAt)
    };
    saveItemNote(state.items[id], refs.itemNote, layoutId);
    applyItemAvailabilityStatus(state.items[id], availabilityStatus);
    if (readItemStockLocations && !refs.itemStockQuantity?.disabled) setItemStockLocations(state.items[id], readItemStockLocations());
    markRecordActivePublicCatalog(state.items[id], layoutId);
    if (containerId && state.containers[containerId] && layout) {
      if (itemIsUnavailable) {
        showToast(unavailablePlacementText, "warning");
        delete state.items[id];
        return;
      }
      if (!placeExistingItemInLayout(id, containerId, layoutId, { changedAt })) {
        delete state.items[id];
        showToast(placementFailedText, "error");
        return;
      }
      setLayoutItemQuantity(layout, id, placementQuantity);
      touchLayout(layoutId, changedAt);
    }
  }

  restoreAdminPublishedLayoutContext(layoutId);
  saveLayoutMutation(layoutId);
  const dialogCloseSettled = closeDialogWithoutRestoringFocus(refs.dialog);
  render();
  return { created, dialogCloseSettled, id: savedItemId, type: "item" };
}
