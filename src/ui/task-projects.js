import {isOwnedProject,isProjectId} from "../sync/task-project.js";
import {REMOTE_REFRESH_INTERVAL_MS} from "../config/constants.js";

const key = user => "bp:tasks:v1:" + user.id + ":project";

export function selectedProject(user) {
  try {
    if (!user?.id || localStorage.getItem("bp:tasks:v1:" + user.id + ":enabled") !== "1") return "";
    const id = sessionStorage.getItem(key(user));
    return isProjectId(id) ? id : "";
  } catch { return ""; }
}

export function leaveMissingProject(user,id) {
  if (!user || selectedProject(user) !== id) return;
  sessionStorage.removeItem(key(user));
  location.reload();
}

export function projectPicker({current, apiFetch, english, canLeave, message, active, offline}) {
  const label = document.createElement("label");
  label.className = "task-project-picker";
  const caption = document.createElement("span");
  const select = document.createElement("select");
  select.id = "taskProject";
  label.append(caption,select);
  const tr = (ru,en) => english() ? en : ru;
  let generation = 0;
  let allowed = new Set();
  let controller, timer, retry;
  let connected = false, supportsEvents = false, pending = false;
  let owner = "", loading = false, lastAttempt = -Infinity;
  let signature = "";
  function hide() {
    generation++;
    controller?.abort();
    clearInterval(timer);
    clearTimeout(retry);
    supportsEvents = pending = false;
    loading = false;
    owner = signature = "";
    lastAttempt = -Infinity;
    label.remove();
    select.replaceChildren();
    allowed.clear();
  }
  function change(id,exit=false) {
    const user = current();
    if (!user || (id && !allowed.has(id))) return false;
    if (!canLeave()) {
      message(tr("Дождитесь сохранения изменений.","Wait for changes to finish saving."));
      return false;
    }
    try {
      if (id) sessionStorage.setItem(key(user),id);
      else sessionStorage.removeItem(key(user));
      if (exit) localStorage.setItem("bp:tasks:v1:" + user.id + ":enabled","0");
    } catch {
      message(tr("Не удалось запомнить проект.","Could not remember the project."));
      return false;
    }
    // A deliberate project switch starts a new storage and sync context.
    location.reload();
    return true;
  }
  select.onchange = () => {
    if (!change(select.value)) select.value = active();
  };
  function show() {
    hide();
    const user = current();
    if (!user) return;
    owner = user.id;
    caption.textContent = tr("Проект","Project");
    select.append(new Option(tr("Основная доска","Main board"),""));
    if (active()) select.append(new Option(tr("Текущий проект","Current project"),active()));
    select.value = active();
    document.querySelector(".layout-select-control").before(label);
    controller = new AbortController();
    const options = {signal:controller.signal};
    const wake = () => {
      if (!connected || !supportsEvents) void refresh();
    };
    window.addEventListener("focus",wake,options);
    window.addEventListener("online",wake,options);
    window.addEventListener("pageshow",wake,options);
    document.addEventListener("visibilitychange",wake,options);
    select.addEventListener("pointerdown",wake,options);
    select.addEventListener("focus",wake,options);
    timer = setInterval(wake,REMOTE_REFRESH_INTERVAL_MS);
    return refresh(true);
  }
  function catalog(event) {
    if (event === "ready") connected = true;
    if (event === "closed") connected = false;
    if (!owner || document.hidden || !navigator.onLine || offline?.()) return;
    if (loading) { pending = true; return; }
    clearTimeout(retry);
    retry = setTimeout(()=>void refresh(false,true),100);
  }
  async function refresh(initial=false, signal=false) {
    const version = generation;
    const valid = () => version === generation && owner && current()?.id === owner && label.isConnected;
    if (!valid() || document.hidden || !navigator.onLine || offline?.() || loading ||
        (!signal && performance.now()-lastAttempt < 1500)) return;
    clearTimeout(retry);
    loading = true;
    lastAttempt = performance.now();
    try {
      const data = await apiFetch("/bike-packing/lists",{connectionFailureMode:"background",silentErrors:!initial});
      if (!valid() || offline?.()) return;
      const projects = data.lists.filter(l => isOwnedProject(l,owner));
      supportsEvents = data.projectEvents === true;
      // A card edit changes updatedAt and can reorder the API response. Keep
      // the native select and its options intact unless the catalog changed.
      const next = JSON.stringify(projects.map(p=>[p.id,p.title]).sort(([a],[b])=>a.localeCompare(b)));
      if (signature === next) return;
      signature = next;
      allowed = new Set(projects.map(l=>l.id));
      select.replaceChildren(select.options[0],...projects.map(l => new Option(l.title, l.id)));
      if (active() && !allowed.has(active())) select.append(new Option(tr("Недоступен","Unavailable"),active()));
      select.value = active();
    } catch {
      if (valid()) supportsEvents = false;
      if (initial && valid()) message(tr("Не удалось загрузить список проектов.","Could not load projects."));
    } finally {
      if (version === generation) {
        loading = false;
        if (pending) {
          pending = false;
          catalog("projects");
        }
      }
    }
  }
  return {hide,show,change,active,catalog};
}
