import { bikePackingPhotoAssetUrl } from "../sync/photos.js";

// Build a view over the selected layout. Keep the original arrangement intact
// so that opening the archive never affects the next synchronization.
export function taskArchive(state, id) {
  const layout = state?.layouts?.[id];
  if (!id || id !== state?.activeLayoutId || !layout?.arrangement) return null;
  const groups = [], cards = [], seen = new Set();
  const arrangement = layout.arrangement;
  function visit(key) {
    if (seen.has(key)) return;
    seen.add(key);
    const box = state.containers[key], group = arrangement.containers[key];
    if (!box || !group) return;
    const column = { id:key, name:box.name, closed:!!box.origin?.archived, count:0 };
    for (const itemId of group.itemIds || []) {
      const item = state.items[itemId];
      if (!item?.origin?.archived || arrangement.items[itemId] !== key) continue;
      cards.push({item,column});
      column.count++;
    }
    if (column.closed || column.count) groups.push(column);
    for (const child of group.childIds || []) visit(child);
  }
  for (const key of arrangement.rootContainerIds || layout.rootContainerIds || []) visit(key);
  return { id, name:layout.name, groups, cards };
}

export function archiveMatches({item}, query) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const number = q.match(/^[#№]?\s*0*(\d+)$/);
  if (number) {
    const n = Number(number[1]);
    const prefix = (item.name || "").match(/^(?:✅\s*)?(?:PR\s*|VID-)?[№#]?\s*(\d+)\b/i);
    return item.origin?.number === n || !!prefix && Number(prefix[1]) === n;
  }
  return [item.name,item.note,...(item.comments || []).map(c=>c?.text)]
    .some(s=>typeof s === "string" && s.toLowerCase().includes(q));
}

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function action(label, run) {
  const node = el("button",label,"ghost");
  node.type = "button";
  node.onclick = run;
  return node;
}

function link(host, href, label) {
  try {
    const url = new URL(href);
    if (!["https:","http:"].includes(url.protocol) || url.username || url.password) return;
    const a = el("a",label || url.href);
    a.href = url.href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    host.append(a);
  } catch { /* Ignore invalid legacy links. */ }
}

export function openTaskArchive(model, tr) {
  const panel = el("dialog",null,"task-archive");
  const heading = el("h2",tr("Архив","Archive"));
  heading.id = "taskArchiveTitle";
  panel.setAttribute("aria-labelledby",heading.id);
  const top = el("div",null,"archive-bar");
  const close = action("×",()=>panel.close());
  close.setAttribute("aria-label",tr("Закрыть архив","Close archive"));
  top.append(heading,close);
  const controls = el("div",null,"archive-controls");
  const tabs = el("div",null,"archive-tabs");
  const closed = model.groups.filter(g=>g.closed);
  const cards = action(tr("Карточки","Cards")+" · "+model.cards.length,()=>switchTab(false));
  const columns = action(tr("Колонки","Columns")+" · "+closed.length,()=>switchTab(true));
  tabs.append(cards,columns);
  const query = el("input"), filter = el("select");
  query.type = "search";
  query.placeholder = tr("Номер, название, заметка или комментарий","Number, title, note or comment");
  query.setAttribute("aria-label",tr("Поиск в архиве","Search archive"));
  filter.setAttribute("aria-label",tr("Исходная колонка","Original column"));
  filter.append(new Option(tr("Все колонки","All columns"),""));
  for (const group of model.groups) filter.append(new Option(group.name,group.id));
  const count = el("small");
  count.setAttribute("role","status");
  controls.append(tabs,query,filter,count);
  const list = el("div",null,"archive-results");
  const detail = el("div",null,"archive-detail");
  detail.hidden = true;
  panel.append(top,el("small",model.name+" · "+tr("Только чтение","Read only")),controls,list,detail);
  let groupView = false;
  function switchTab(next) {
    groupView = next;
    query.value = filter.value = "";
    render();
  }
  function showCard(row, opener) {
    const {item,column} = row;
    const offset = list.scrollTop;
    const back = action(tr("← К списку","← Back to list"),()=>{
      detail.hidden = true;
      detail.replaceChildren();
      controls.hidden = list.hidden = false;
      list.scrollTop = offset;
      opener.focus({preventScroll:true});
    });
    controls.hidden = list.hidden = true;
    detail.hidden = false;
    const source = item.origin?.number ? column.name+" · Trello #"+item.origin.number : column.name;
    detail.replaceChildren(back,el("small",source),el("h3",item.name));
    if (item.note) detail.append(el("p",item.note));
    if (item.comments?.length) {
      detail.append(el("h4",tr("Комментарии","Comments")));
      for (const c of item.comments) if (c?.text) detail.append(el("p",c.text,"archive-comment"));
    }
    if (item.images?.length || item.links?.length) detail.append(el("h4",tr("Вложения и ссылки","Attachments and links")));
    for (const image of item.images || []) {
      const photo = item.photos?.find(p=>p.id === image.photoId);
      if (photo && image.photoId && (!photo.listId || photo.listId === model.id)) {
        link(detail,bikePackingPhotoAssetUrl(model.id,photo.id,"file"),image.name);
      } else detail.append(el("span",image.name+" · "+tr("см. оригинал","see original")));
    }
    for (const url of item.links || []) link(detail,url);
    if (item.origin?.url) link(detail,item.origin.url,tr("Оригинал в Trello","Original in Trello"));
    detail.scrollTop = 0;
    back.focus({preventScroll:true});
  }
  function render() {
    list.replaceChildren();
    cards.setAttribute("aria-pressed",String(!groupView));
    columns.setAttribute("aria-pressed",String(groupView));
    filter.hidden = query.hidden = groupView;
    const rows = groupView ? closed : model.cards.filter(row=>
      (!filter.value || row.column.id === filter.value) && archiveMatches(row,query.value));
    count.textContent = groupView ? tr("Закрытые колонки","Closed columns") : tr("Найдено ","Results ")+rows.length;
    if (!rows.length) list.append(el("p",tr("Нет результатов","No results")));
    let index = 0;
    function more() {
      const end = Math.min(rows.length,index+40);
      for (;index<end;index++) {
        const row = rows[index];
        const entry = action("",()=>{
          if (groupView) {
            groupView = false;
            filter.value = row.id;
            render();
            query.focus();
          } else showCard(row,entry);
        });
        const meta = groupView ? String(row.count) : [row.column.name,
          row.item.origin?.number && "Trello #"+row.item.origin.number].filter(Boolean).join(" · ");
        entry.append(el("strong",groupView ? row.name : row.item.name),el("small",meta));
        list.append(entry);
      }
      if (index<rows.length) {
        const next = action(tr("Показать ещё","Show more"),()=>{ next.remove(); more(); });
        list.append(next);
      }
    }
    more();
    list.scrollTop = 0;
  }
  query.oninput = filter.onchange = render;
  panel.onclose = ()=>panel.remove();
  document.body.append(panel);
  render();
  panel.showModal();
  query.focus({preventScroll:true});
  return panel;
}
