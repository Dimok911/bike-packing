import { isTaskLayout } from "../state/task-layout.js";
import {
  DEMO_SHARED_LAYOUT_ID,
  GUEST_DEMO_COPY_FLAG
} from "../config/constants.js";
import { renderLayoutChoiceMenu } from "./layout-choice-menu.js";
import { layoutTripCount, layoutTripCountLabel } from "../state/layout-trips.js";
import { orderedLayouts } from "../state/layout-order.js";
import { publicTemplateOptionAccess } from "../public/public-template-availability.js";

function setScopedControlState(element, active, keepSpace) {
  if (!element) return;
  if (keepSpace) {
    element.hidden = false;
    element.classList.toggle("scoped-control-muted", !active);
    element.setAttribute("aria-disabled", String(!active));
    return;
  }
  element.classList.remove("scoped-control-muted");
  element.removeAttribute("aria-disabled");
  element.hidden = !active;
}

export function updateViewScopedControlsUi({
  document,
  isFilterContextActive = () => false,
  isSharedLayoutView = () => false,
  requestAnimationFrame = (callback) => callback(),
  refs,
  state,
  updateCompactStickyControls = () => {},
  updateLayoutCollapseAllToggle = () => {},
  updatePackingViewModeControl = () => {},
  view = ""
} = {}) {
  const sharedView = isSharedLayoutView();
  const filtersVisible = view === "packing" || view === "items" || view === "bags";
  const categoryVisible = view === "packing" || view === "items" || view === "bags";
  document.querySelectorAll("[data-main-filter-control]").forEach((element) => {
    const isCollectionActions = element === refs.collectionActions;
    const isCategoryFilter = element === refs.categoryFilterLabel;
    const visible = isCollectionActions
      ? !sharedView && view === "packing" && state.collectionMode
      : isCategoryFilter
        ? categoryVisible
        : filtersVisible;
    const keepSpace = isCollectionActions
      ? !sharedView && state.collectionMode
      : true;
    setScopedControlState(element, visible, keepSpace);
  });
  setScopedControlState(refs.metaToggleBtn, view === "packing" || view === "items" || view === "bags", true);
  updatePackingViewModeControl(view);
  updateLayoutCollapseAllToggle();
  refs.summary.classList.toggle("scoped-control-muted", view === "settings");
  refs.summary.setAttribute("aria-disabled", String(view === "settings"));
  refs.filterNav.hidden = !filtersVisible || !isFilterContextActive();
  requestAnimationFrame(updateCompactStickyControls);
}

export function resetContentFilterControls({
  clearTimeout = () => {},
  refs,
  runtime
} = {}) {
  if (!refs || !runtime) return false;
  const hadActiveFilters = Boolean(
    refs.searchInput?.value?.trim() ||
    refs.locationFilter?.value ||
    runtime.selectedCategoryFilters?.length
  );
  if (runtime.searchRenderTimer) {
    clearTimeout(runtime.searchRenderTimer);
    runtime.searchRenderTimer = null;
  }
  if (runtime.searchContextCommitTimer) {
    clearTimeout(runtime.searchContextCommitTimer);
    runtime.searchContextCommitTimer = null;
  }
  if (refs.searchInput) refs.searchInput.value = "";
  if (refs.locationFilter) refs.locationFilter.value = "";
  runtime.selectedCategoryFilters = [];
  runtime.filterMatchIndex = 0;
  runtime.filterMatchSignature = "";
  runtime.pendingFilterJump = false;
  runtime.suppressNextFilterJump = false;
  return hadActiveFilters;
}

export function contentFilterHasNoResults({
  active = false,
  context = false,
  contextHasMatches = null,
  root = null
} = {}) {
  if (!active || !root?.querySelector) return false;
  if (context) {
    if (typeof contextHasMatches === "boolean") return !contextHasMatches;
    return !root.querySelector(".filter-match[data-filter-match-id]");
  }
  return Boolean(root.querySelector(".empty-filtered"));
}

export function applyContentFilterHighlight({
  refs = {},
  searchActive = false,
  locationActive = false,
  categoryActive = false,
  noResults = false,
  activeBadgeText = "FILTER",
  noResultsBadgeText = "NO RESULTS"
} = {}) {
  const entries = [
    [refs.searchInput, refs.searchFilterLabel, searchActive],
    [refs.locationFilter, refs.locationFilterLabel, locationActive],
    [refs.categoryFilter, refs.categoryFilterLabel, categoryActive]
  ];
  entries.forEach(([control, label, active]) => {
    const empty = Boolean(active && noResults);
    control?.classList?.toggle("filter-active", Boolean(active));
    control?.classList?.toggle("filter-no-results", empty);
    label?.classList?.toggle("filter-label-active", Boolean(active));
    label?.classList?.toggle("filter-label-no-results", empty);
    if (label?.dataset) {
      label.dataset.filterStatus = active ? (empty ? noResultsBadgeText : activeBadgeText) : "";
    }
  });
}

export function renderFilterControls({
  activeAdminDraftOptionLabel = () => "",
  activeDemoTemplateListId = "",
  activeReadOnlyLayoutId = () => "",
  adminPublicLayoutOptions = () => [],
  arePublishedTemplatesBlocked = () => false,
  canEditPublishedTemplatesNow = () => false,
  canEditLocalUnpublishedAdminTemplate = () => false,
  canManageActiveLayout = () => false,
  canOpenAdminPublishedEdit = () => false,
  canUsePrivateState = () => false,
  canViewAdminPublishedCatalog = () => false,
  currentSharedLayouts = () => [],
  demoCopyActionText = () => "",
  demoTemplateChoiceForEntry = () => "",
  demoTemplateChoiceForLanguage = () => "",
  demoTemplateFallbackName = () => "",
  dictionaryValueLabel = (value) => value,
  normalizeDemoName = (name) => name,
  demoTemplatesForUiLanguage = () => [],
  dictionaryOptionsForUi = () => [],
  fillSelect = () => {},
  getActiveEditableLayoutId = () => "",
  isDemoLayoutChoice = () => false,
  isLayoutLocked = () => false,
  isReadOnlyStateScope = () => false,
  isSharedLayoutView = () => false,
  layoutDisplayNameForLanguage = (layout) => layout?.name || "",
  linkedSharedListLayout = null,
  publicLayoutChoiceForLayout = () => "",
  readonlyPublicTemplateOptionLabel = (label) => label,
  refs,
  renderItemCategoryPicker = () => {},
  selectedCategoryFilters = [],
  state,
  t = (key) => key,
  templateDraftLayoutId = () => "",
  uiLanguage = "",
  updateCategoryFilterButton = () => {},
  updateFilterContextToggle = () => {},
  updateFilterHighlights = () => {},
  updateLayoutCollapseAllToggle = () => {},
  updateLayoutLoadStatusUi = () => {},
  updateMetaToggle = () => {}
} = {}) {
  const personalLayouts = orderedLayouts(state.layouts || {}, {
    guestDemoCopyFlag: GUEST_DEMO_COPY_FLAG,
    includeLayout: (layout) => canUsePrivateState()
      ? !layout.adminDemo && !layout.adminSharedSourceId
      : Boolean(layout?.[GUEST_DEMO_COPY_FLAG]),
    locale: uiLanguage || "ru"
  });
  const readonlyLayoutId = activeReadOnlyLayoutId();
  const activeEditableLayoutId = getActiveEditableLayoutId();
  const activeLayout = state.layouts?.[activeEditableLayoutId];
  const selectedLayoutValue = isReadOnlyStateScope()
    ? (readonlyLayoutId === DEMO_SHARED_LAYOUT_ID ? demoTemplateChoiceForLanguage(uiLanguage, activeDemoTemplateListId) : `shared:${readonlyLayoutId}`)
    : publicLayoutChoiceForLayout(activeLayout) || activeEditableLayoutId;
  const publicTemplatesBlocked = arePublishedTemplatesBlocked();
  const showAdminCatalog = canViewAdminPublishedCatalog();
  const adminCatalogReadOnly = showAdminCatalog && !canEditPublishedTemplatesNow();
  const publicOptionAccess = publicTemplateOptionAccess({
    adminCatalogReadOnly
  });
  const demoTemplates = demoTemplatesForUiLanguage(uiLanguage);
  let publicOptions = showAdminCatalog
    ? adminPublicLayoutOptions({
      disabled: publicOptionAccess.disabled,
      readonly: publicOptionAccess.readonly,
      canView: true
    })
    : [
      ...demoTemplates.map((demoTemplate) => [
        demoTemplateChoiceForEntry(demoTemplate),
        readonlyPublicTemplateOptionLabel(
          `${t("template.prefix")}: ${normalizeDemoName(demoTemplate?.name || demoTemplateFallbackName(uiLanguage), demoTemplate?.language || uiLanguage)}`,
          { readonly: publicOptionAccess.readonly }
        ),
        "demo",
        publicOptionAccess.disabled
      ]),
      ...(linkedSharedListLayout ? [[
        `shared:${linkedSharedListLayout.id}`,
        readonlyPublicTemplateOptionLabel(`${t("template.prefix")}: ${linkedSharedListLayout.name}`, { readonly: publicOptionAccess.readonly }),
        "shared",
        publicOptionAccess.disabled
      ]] : []),
      ...currentSharedLayouts(uiLanguage).map((layout) => [
        `shared:${layout.id}`,
        readonlyPublicTemplateOptionLabel(`${t("template.prefix")}: ${layout.name}`, { readonly: publicOptionAccess.readonly }),
        "shared",
        publicOptionAccess.disabled
      ])
    ];
  const activeAdminLabel = activeAdminDraftOptionLabel(activeLayout);
  const selectedDraftEditable = Boolean(
    activeLayout && canEditLocalUnpublishedAdminTemplate(activeLayout)
  );
  if (activeAdminLabel) {
    const label = readonlyPublicTemplateOptionLabel(activeAdminLabel, {
      readonly: adminCatalogReadOnly && !selectedDraftEditable
    });
    if (publicOptions.some((option) => option[0] === selectedLayoutValue)) {
      publicOptions = publicOptions.map((option) =>
        option[0] === selectedLayoutValue ? [option[0], label, option[2], option[3]] : option
      );
    } else {
      publicOptions = [[selectedLayoutValue, label, activeLayout?.adminDemo ? "demo" : "shared", false], ...publicOptions];
    }
  }
  const withTrips = (label, layout) => {
    const count = layoutTripCountLabel(layout, uiLanguage);
    return count ? `${label} (${count})` : label;
  };
  const publicLayouts = [...demoTemplates, ...currentSharedLayouts(uiLanguage), ...(linkedSharedListLayout ? [linkedSharedListLayout] : [])];
  const layoutOptions = [
    ...publicOptions.map(option => {
      const source = Object.values(state.layouts || {}).find(layout => publicLayoutChoiceForLayout(layout) === option[0])
        || publicLayouts.find(layout => `shared:${layout.id}` === option[0] || demoTemplateChoiceForEntry(layout) === option[0]);
      return [option[0], withTrips(option[1], source), option[2], option[3], { label: option[1], count: layoutTripCount(source), description: layoutTripCountLabel(source, uiLanguage) }];
    }),
    ...personalLayouts.map((layout) => [
      layout.id,
      withTrips(`${isLayoutLocked(layout) ? t("layout.lockedOptionPrefix") : ""}${layoutDisplayNameForLanguage(layout, uiLanguage)}`, layout),
      "personal", false, { label: `${isLayoutLocked(layout) ? t("layout.lockedOptionPrefix") : ""}${layoutDisplayNameForLanguage(layout, uiLanguage)}`, count: layoutTripCount(layout), description: layoutTripCountLabel(layout, uiLanguage) }
    ])
  ];
  fillSelect(refs.layoutSelect, layoutOptions, selectedLayoutValue);
  updateLayoutLoadStatusUi();
  const selectedTemplateDraftId = templateDraftLayoutId(selectedLayoutValue);
  const selectedTemplateDraft = selectedTemplateDraftId ? state.layouts?.[selectedTemplateDraftId] : null;
  refs.layoutSelect.classList.toggle("layout-select-demo", isDemoLayoutChoice(selectedLayoutValue) || Boolean(selectedTemplateDraft?.adminDemo));
  refs.layoutSelect.classList.toggle("layout-select-shared", String(selectedLayoutValue).startsWith("shared:") || Boolean(selectedTemplateDraftId && !selectedTemplateDraft?.adminDemo));
  const selectedPublicReadonly = publicOptionAccess.readonly && !selectedDraftEditable;
  refs.layoutSelect.classList.toggle("layout-select-readonly-public", selectedPublicReadonly);
  refs.layoutSelect.title = selectedPublicReadonly
    ? (uiLanguage === "en" ? "Offline: templates are read-only" : "Офлайн: шаблоны доступны только для просмотра")
    : "";
  renderLayoutChoiceMenu(refs.layoutSelect, layoutOptions, uiLanguage);
  const sharedLayoutView = isSharedLayoutView();
  refs.newLayoutBtn.textContent = sharedLayoutView
    ? (activeReadOnlyLayoutId() === DEMO_SHARED_LAYOUT_ID && !canOpenAdminPublishedEdit() ? demoCopyActionText() : t("buttons.copyAll"))
    : t("buttons.newLayout");
  const newLayoutAccessibleLabel = sharedLayoutView ? refs.newLayoutBtn.textContent : t("tooltips.newLayout");
  refs.newLayoutBtn.setAttribute("aria-label", newLayoutAccessibleLabel);
  refs.newLayoutBtn.title = newLayoutAccessibleLabel;
  if (refs.editLayoutBtn) {
    const canManageLayout = canManageActiveLayout();
    const hideManageLayout = isReadOnlyStateScope() || isSharedLayoutView() || !state.layouts?.[activeEditableLayoutId];
    refs.editLayoutBtn.hidden = hideManageLayout;
    refs.editLayoutBtn.disabled = !canManageLayout;
    refs.editLayoutBtn.setAttribute("aria-label", t("tooltips.editLayout"));
    refs.editLayoutBtn.title = t("tooltips.editLayout");
    refs.editLayoutBtn.closest(".layout-actions")?.classList.toggle("layout-actions-single", hideManageLayout);
  }
  fillSelect(
    refs.layoutCopyFrom,
    personalLayouts.map((layout) => [layout.id, withTrips(layoutDisplayNameForLanguage(layout, uiLanguage), layout)]),
    activeEditableLayoutId
  );
  const nextSelectedCategoryFilters = selectedCategoryFilters.filter((category) => dictionaryOptionsForUi("category").includes(category));
  const locationOptions = dictionaryOptionsForUi("location");
  fillSelect(refs.locationFilter, [["", t("filters.allPlaces")], ...locationOptions.map((loc) => [loc, dictionaryValueLabel(loc)])], refs.locationFilter.value);
  updateCategoryFilterButton();
  fillSelect(refs.itemLocation, dictionaryOptionsForUi("location").map((loc) => [loc, dictionaryValueLabel(loc)]));
  renderItemCategoryPicker();
  refs.clearSearchBtn.hidden = !refs.searchInput.value.trim();
  const locationFilterActive = Boolean(refs.locationFilter.value);
  const categoryFilterActive = nextSelectedCategoryFilters.length > 0;
  refs.clearLocationFilterBtn.hidden = !locationFilterActive;
  refs.clearCategoryFilterBtn.hidden = !categoryFilterActive;
  refs.clearLocationFilterBtn.parentElement.classList.toggle("filter-field-active", locationFilterActive);
  refs.clearCategoryFilterBtn.parentElement.classList.toggle("filter-field-active", categoryFilterActive);
  updateFilterHighlights();
  updateMetaToggle();
  updateLayoutCollapseAllToggle();
  updateFilterContextToggle();
  refs.collectionModeBtn.closest(".collection-panel")?.classList.toggle("collection-panel-active", state.collectionMode);
  refs.collectionModeBtn.textContent = state.collectionMode ? t("collection.enabled") : t("collection.mode");
  refs.collectionModeBtn.classList.toggle("active", state.collectionMode);
  refs.unpackedOnlyBtn.hidden = !state.collectionMode;
  refs.unpackedOnlyBtn.textContent = state.showOnlyUnpacked ? t("collection.filterUnpacked") : t("collection.showUnpacked");
  refs.unpackedOnlyBtn.classList.toggle("active", state.showOnlyUnpacked);
  refs.unpackAllBtn.hidden = isTaskLayout(state.activeLayoutId) || !state.collectionMode || !Object.values(state.packedItems || {}).some(Boolean);
  return {
    selectedCategoryFilters: nextSelectedCategoryFilters
  };
}
