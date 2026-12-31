import { createTaskAccess, matchesTaskAccount } from "../auth/task-access.js";
import { escapeHtml } from "../utils/html.js";
import { openTaskArchive } from "./task-archive.js";

const labels = {
  "app.title": ["Задачи","Tasks"], "labels.layout": ["Проект","Project"],
  "tabs.packing": ["Доска","Board"], "tabs.items": ["Карточки","Cards"], "tabs.bags": ["Колонки","Columns"],
  "placeholders.search": ["название, номер, заметка или комментарий","title, number, note or comment"],
  "items.addItem": ["Добавить задачу","Add task"], "forms.itemNamePlaceholder": ["Название задачи","Task title"],
  "forms.placeIn": ["Добавить в колонку","Add to column"], "forms.locatedIn": ["В колонке","In column"],
  "forms.moveInsideLayout": ["Перенести в другую колонку","Move to another column"],
  "forms.placeInLayout": ["Добавить в проект","Add to project"], "replacement.itemAction": ["Заменить задачу","Replace task"],
  "forms.bagOrPlaceNamePlaceholder": ["Название колонки","Column name"],
  "forms.newSubcontainerPlaceholder": ["Новый раздел","New section"],
  "forms.copyToLayout": ["Скопировать в другой проект","Copy to project"],
  "forms.removeFromLayout": ["Убрать из проекта","Remove from project"],
  "forms.inCurrentLayout": ["В этот проект","This project"], "forms.choosePlace": ["Выберите колонку","Select column"],
  "forms.chooseLayoutPlace": ["Выберите проект и колонку","Select project and column"],
  "forms.outsideLayout": ["Вне проекта","Outside project"],
  "layout.namePlaceholder": ["Название проекта","Project name"], "layout.notesPlaceholder": ["Описание проекта","Project description"],
  "packing.addRootTitle": ["Добавить колонку","Add column"], "packing.addRootText": ["Выбрать или создать","Choose or create"],
  "packing.emptyTitle": ["Начните с колонки","Start with a column"],
  "packing.emptyText": ["Перетаскивайте карточки между колонками.","Move cards between columns."],
  "packing.emptyAction": ["Добавить колонку","Add column"], "packing.emptyHint": ["Откройте вкладку «Колонки».","Open the Columns tab."],
  "formDraft.newItem": ["Новая задача","New task"], "formDraft.newContainer": ["Новая колонка","New column"],
  "tooltips.markPacked": ["Выполнить задачу","Complete task"], "tooltips.markUnpacked": ["Снять отметку","Reopen task"],
  "tooltips.packed": ["Выполнено","Done"], "tooltips.unpacked": ["Не выполнено","Open"], "tooltips.addItem": ["Добавить задачу","Add task"]
};

export const taskView = {
  enabled: false, onlyOpen: false, photos: true, notes: true, showAllStages: false,
  expanded: new Set(),
  label(key, language) { return this.enabled ? labels[key]?.[language === "en" ? 1 : 0] : undefined; }
};

const stages = [
  ["unpublished","Без отметки","Unmarked"],
  ["pending","Ожидает публикации","Pending publication"],
  ["published","Опубликовано","Published"]
];
function notePreview(item) {
  const text = item?.note || "";
  if (taskView.expanded.has(item.id) || text.length <= 384) return text;
  return text.slice(0,384).replace(/[\uD800-\uDBFF]$/,"") + "…";
}

export function taskDetails(item, english, locked) {
  const ref = item.origin?.number;
  const note = taskView.notes && typeof item.note === "string" && item.note.trim()
    ? `<button type="button" class="task-note" aria-expanded="${taskView.expanded.has(item.id)}">${escapeHtml(notePreview(item))}</button>` : "";
  const number = Number.isSafeInteger(ref) ? `<span class="task-number">#${ref}</span>` : "";
  const marked = item.publication === "published" || item.publication === "pending";
  let stage = "";
  if (marked || (taskView.showAllStages && !locked)) {
    const selected = marked ? item.publication : "unpublished";
    const options = stages.map(([key,ru,en]) => `<option value="${key}"${key === selected ? " selected" : ""}>${english ? en : ru}</option>`).join("");
    stage = `<select class="task-stage" aria-label="${english?"Publication":"Публикация"} · ${escapeHtml(item.name)}"${locked?" disabled":""}>${options}</select>`;
  }
  const info = number || stage ? `<div class="task-info">${number}${stage}</div>` : "";
  const comments = Array.isArray(item.comments) ? item.comments.filter(c=>typeof c?.text === "string") : [];
  const discussion = !comments.length ? "" : `<details class="task-comments"><summary>${english?"Comments":"Комментарии"} · ${comments.length}</summary>${comments.map(c=>`<p>${escapeHtml(c.text)}</p>`).join("")}</details>`;
  return note || info || discussion ? `<div class="task-details">${note}${info}${discussion}</div>` : "";
}

function button(label, action) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "ghost";
  btn.textContent = label;
  btn.onclick = action;
  return btn;
}

export function installTaskMode({ current, apiFetch, refresh, english, editStage, projects, readItem, readArchive }) {
  const head = document.querySelector(".topbar h1");
  const access = createTaskAccess({ current, apiFetch });
  const tools = document.createElement("div");
  tools.className = "task-controls";
  let owner = null, candidate = null, dialog = null, taps = 0, last = 0;
  const tr = (ru,en) => english() ? en : ru;
  function pref(name,value) {
    const key = "bp:tasks:v1:" + owner.id + ":" + name;
    try {
      if (value !== undefined) localStorage.setItem(key, value ? "1" : "0");
      return localStorage.getItem(key);
    } catch { return null; }
  }
  function show(next) {
    archiveDialog?.close();
    taskView.onlyOpen = false;
    taskView.showAllStages = false;
    taskView.expanded.clear();
    if (next) {
      taskView.notes = pref("notes") !== "0";
      taskView.photos = pref("photos") !== "0";
    }
    taskView.enabled = next;
    document.body.classList.toggle("task-mode",next);
    if (next) void projects.show();
    else projects.hide();
    if (next) document.getElementById("metaToggleBtn").before(tools);
    else tools.remove();
  }
  function enable(next) {
    if (!owner || current()?.id !== owner.id) return;
    pref("enabled",next);
    show(next);
    refresh(true);
  }
  function open() {
    if (dialog || !owner || current()?.id !== owner.id) return;
    const user = owner;
    const box = document.createElement("dialog");
    dialog = box;
    box.className = "task-access";
    box.setAttribute("aria-labelledby","taskAccessTitle");
    const title = document.createElement("h2");
    title.id = "taskAccessTitle";
    const text = document.createElement("p");
    const error = document.createElement("p");
    error.setAttribute("role","alert");
    const form = document.createElement("form");
    const code = document.createElement("input");
    code.type = "password";
    code.autocomplete = "one-time-code";
    code.maxLength = 512;
    code.placeholder = tr("Код из письма","Code from email");
    code.setAttribute("aria-label",code.placeholder);
    code.hidden = true;
    const cancel = button(tr("Отмена","Cancel"),()=>box.close());
    const submit = document.createElement("button");
    submit.type = "submit";
    const exit = taskView.enabled;
    title.textContent = exit ? tr("Закрыть режим «Задачи»?","Close Tasks?") : tr("Режим «Задачи»","Tasks mode");
    text.textContent = exit ? tr("Задачи и отметки сохранятся.","Cards and checkmarks will be preserved.")
      : tr("Отправить код на рабочую почту Bike Packing?","Send a code to your Bike Packing work email?");
    submit.textContent = exit ? tr("Закрыть режим","Close Tasks") : tr("Получить код","Send code");
    const actions = document.createElement("footer");
    actions.append(cancel,submit);
    form.append(text,code,error,actions);
    box.append(title,form);
    box.onclose = () => { code.value = ""; box.remove(); if (dialog === box) dialog = null; };
    const live = () => box.open && owner === user && current()?.id === user.id;
    form.onsubmit = async event => {
      event.preventDefault();
      if (!live() || submit.disabled) return;
      if (exit) {
        box.close();
        if (projects.active()) projects.change("",true);
        else enable(false);
        return;
      }
      const sending = code.hidden;
      submit.disabled = true;
      error.textContent = "";
      try {
        if (sending) {
          await access.send(user, english()?"en":"ru");
          if (!live()) return;
          code.hidden = false;
          code.required = true;
          text.textContent = tr("Вставьте код для ручного входа. Ссылку из письма открывать не нужно.","Paste the manual sign-in code. Leave the email link unopened.");
          submit.textContent = tr("Включить задачи","Enable tasks");
          code.focus();
        } else {
          const value = code.value;
          code.value = "";
          await access.verify(user,value);
          if (!live()) return;
          box.close();
          enable(true);
        }
      } catch {
        error.textContent = sending ? tr("Не удалось подтвердить отправку. Проверьте почту и соединение.","Delivery unconfirmed. Check your email and connection.")
          : tr("Код не принят. Проверьте код или откройте окно заново для нового письма.","Code not accepted. Check it or reopen this dialog to request a new email.");
      } finally { submit.disabled = false; }
    };
    document.body.append(box);
    box.showModal();
  }
  head.addEventListener("click",()=>{
    if (!owner || current()?.id !== owner.id) return;
    const now = performance.now();
    taps = now-last <= 600 ? taps+1 : 1;
    last = now;
    if (taps === 3) { taps = 0; open(); }
  });

  // Handle controls inside the card before packing drag or the item editor.
  const board = document.getElementById("packingView");
  for (const type of ["pointerdown","mousedown","touchstart","click","dblclick","change"]) {
    board.addEventListener(type,event=>{
      if (!taskView.enabled || !event.target.closest(".task-details")) return;
      const id = event.target.closest("[data-item-id]")?.dataset.itemId;
      if (!id) return;
      event.stopImmediatePropagation();
      if (type === "click" && event.target.matches(".task-note")) {
        const expanded = taskView.expanded;
        if (expanded.has(id)) expanded.delete(id); else expanded.add(id);
        event.target.setAttribute("aria-expanded",String(expanded.has(id)));
        event.target.textContent = notePreview(readItem(id));
      }
      if (type === "change" && event.target.matches(".task-stage") &&
          current()?.id === owner?.id && stages.some(([value])=>value === event.target.value)) {
        editStage(id,event.target.value);
      }
    },true);
  }
  function toggle(field) {
    taskView[field] = !taskView[field];
    if (field === "photos" || field === "notes") pref(field,taskView[field]);
    refresh(false);
  }
  const filters = ["onlyOpen","photos","notes","showAllStages"].map(field=>{
    const control = button("",()=>toggle(field));
    control.dataset.taskToggle = field;
    tools.append(control);
    return control;
  });
  let archiveDialog = null;
  const archiveButton = button("",()=>{
    if (!taskView.enabled || !owner || current()?.id !== owner.id || archiveDialog?.open) return;
    const model = readArchive?.();
    if (!model || model.id !== projects.active()) return;
    const panel = openTaskArchive(model,tr);
    panel.dataset.projectId = model.id;
    archiveDialog = panel;
    panel.addEventListener("close",()=>{
      if (archiveDialog === panel) archiveDialog = null;
    },{once:true});
  });
  archiveButton.id = "taskArchiveButton";
  archiveButton.setAttribute("aria-haspopup","dialog");
  tools.append(archiveButton);
  function updateTools() {
    if (archiveDialog?.open && archiveDialog.dataset.projectId !== projects.active()) archiveDialog.close();
    archiveButton.hidden = !projects.active();
    archiveButton.textContent = tr("Архив","Archive");
    const names = [tr("Только невыполненные","Only open"),tr("Картинки","Images"),tr("Заметки","Notes"),tr("Все статусы","All statuses")];
    filters.forEach((b,i)=>{
      b.textContent = names[i];
      if (b.dataset.taskToggle === "showAllStages") b.title = tr("Показать выбор статуса публикации на всех карточках", "Show publication controls on every card");
      b.setAttribute("aria-pressed",String(taskView[b.dataset.taskToggle]));
    });
  }
  function update() {
    const user = current();
    if (taskView.enabled) updateTools();
    if (candidate?.id === user?.id && candidate?.email === user?.email) return false;
    const previouslyEnabled = taskView.enabled;
    const next = candidate = user ? {id:user.id,email:user.email} : null;
    owner = null;
    taps = 0;
    dialog?.close();
    head.classList.remove("task-entry");
    if (previouslyEnabled) show(false);
    if (next) {
      void (async()=>{
        if (!await matchesTaskAccount(next) || candidate !== next) return;
        await access.check(next);
        if (candidate !== next || current()?.id !== next.id) return;
        owner = next;
        head.classList.add("task-entry");
        if (pref("enabled") === "1") {
          show(true);
          refresh(true);
        }
      })().catch(()=>{ if (candidate === next) candidate = null; });
    }
    return previouslyEnabled;
  }
  return {update, catalog:projects.catalog};
}
