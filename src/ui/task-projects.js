import {isOwnedProject,isProjectId} from "../sync/task-project.js";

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

export function projectPicker({current, apiFetch, english, canLeave, message, active}) {
  const label = document.createElement("label");
  label.className = "task-project-picker";
  const caption = document.createElement("span");
  const select = document.createElement("select");
  select.id = "taskProject";
  label.append(caption,select);
  const tr = (ru,en) => english() ? en : ru;
  let generation = 0;
  let allowed = new Set();
  function hide() {
    generation++;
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
  async function show() {
    hide();
    const version = generation;
    const user = current();
    if (!user) return;
    caption.textContent = tr("Проект","Project");
    select.append(new Option(tr("Основная доска","Main board"),""));
    if (active()) select.append(new Option(tr("Текущий проект","Current project"),active()));
    select.value = active();
    document.querySelector(".layout-select-control").before(label);
    try {
      const data = await apiFetch("/bike-packing/lists",{connectionFailureMode:"background"});
      if (version !== generation || current()?.id !== user.id) return;
      const projects = data.lists.filter(l => isOwnedProject(l,user.id));
      allowed = new Set(projects.map(l=>l.id));
      select.replaceChildren(select.options[0],...projects.map(l => new Option(l.title, l.id)));
      if (active() && !allowed.has(active())) select.append(new Option(tr("Недоступен","Unavailable"),active()));
      select.value = active();
    } catch {
      if (version === generation) message(tr("Не удалось загрузить список проектов.","Could not load projects."));
    }
  }
  return {hide,show,change,active};
}
