// Dedicated lists share a wire format with bikepacking-api/mcp/task-notes.mjs.
// Keep the browser's working state in plain text and limit inflated bytes while streaming.
const MiB = 1024 * 1024;
const limit = 2 * MiB;
const utf8 = new TextEncoder();
const size = value => utf8.encode(JSON.stringify(value)).length;
const tag = "bike-packing:private-tasks-v1";
export const isProjectId = id => typeof id === "string" && /^bp-task-[a-f0-9]{28}$/.test(id);

export function isOwnedProject(list, userId) {
  return Boolean(userId && list?.ownerId === userId && list.visibility === "private" &&
    list.role === "owner" && list.sourceType === "user" && list.isDefault === false &&
    isProjectId(list.id) && Array.isArray(list.tags) && list.tags.includes(tag));
}

function check(ok) {
  if (!ok) throw new Error("Не удалось проверить данные проекта. Запись остановлена.");
}
function validateBoard(payload, id) {
  check(isProjectId(id) && payload?.taskBoardId === id && payload.activeLayoutId === id &&
    payload.layouts?.[id]?.id === id && Object.keys(payload.layouts).length === 1 &&
    payload.items && payload.containers);
}
function checkText(note, comments) {
  check(typeof note === "string" && note.length <= 65536 && Array.isArray(comments) &&
    comments.length <= 100 && comments.every(c => typeof c?.text === "string" && c.text.length <= 4096));
}

async function unpack(value, max) {
  check(typeof value === "string" && value.length <= MiB && max > 0);
  const bytes = Uint8Array.from(atob(value), c => c.charCodeAt(0));
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const decoder = new TextDecoder("utf-8", { fatal:true, ignoreBOM:true });
  let text = "", count = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      count += part.value.byteLength;
      check(count <= max);
      text += decoder.decode(part.value, {stream:true});
    }
    return {text:text + decoder.decode(), count};
  } finally { await reader.cancel().catch(() => {}); }
}

export async function decodeProject(record, id, userId) {
  check(isOwnedProject(record, userId) && record.id === id);
  validateBoard(record.payload, id);
  const payload = structuredClone(record.payload);
  let remaining = limit;
  if (Object.hasOwn(payload,"taskTextGzip")) {
    const {text,count} = await unpack(payload.taskTextGzip, remaining);
    remaining -= count;
    const rows = JSON.parse(text);
    check(Array.isArray(rows) && rows.length <= 5000);
    for (const tuple of rows) {
      check(Array.isArray(tuple) && tuple.length === 3);
      const [key,note,comments] = tuple;
      check(typeof key === "string" && Object.hasOwn(payload.items,key));
      const row = payload.items[key];
      check(row?.id === key && !["note","comments","taskNoteGzip"].some(k => Object.hasOwn(row,k)));
      checkText(note,comments);
      Object.assign(row,{note,comments});
    }
    delete payload.taskTextGzip;
  }
  for (const row of Object.values(payload.items)) {
    if (!Object.hasOwn(row,"taskNoteGzip")) continue;
    check(!Object.hasOwn(row,"note"));
    const {text,count} = await unpack(row.taskNoteGzip, Math.min(remaining, 4*65536));
    checkText(text,row.comments ?? []);
    remaining -= count;
    row.note = text;
    delete row.taskNoteGzip;
  }
  check(size(payload) <= limit);
  return {...record,payload};
}

// The site may add display defaults while normalizing items. Compare original
// Trello fields and relative archive order, ignoring only browser UI metadata.
export function checkArchive(previous, next, id) {
  function archive(payload) {
    const arrangement = payload.layouts[id].arrangement;
    const ids = Object.keys(payload.items).filter(k=>payload.items[k].origin?.archived).sort();
    const archived = new Set(ids);
    const groups = new Set(ids.map(k=>arrangement.items[k]));
    return JSON.stringify([
      ids.map(k=>{
        const {origin,name,note,comments,links,images,publication}=payload.items[k];
        return [k,origin,name,note,comments,links,images,publication,arrangement.items[k],!!arrangement.packedItems?.[k]];
      }),
      [...groups].map(key=>arrangement.containers[key].itemIds.filter(k=>archived.has(k)))
    ]);
  }
  if (archive(previous) !== archive(next)) throw Error("Архив доступен только для чтения");
}

export async function encodeProject(payload, id) {
  validateBoard(payload,id);
  check(!Object.hasOwn(payload,"taskTextGzip"));
  const out = structuredClone(payload);
  const text = [];
  for (const [key,row] of Object.entries(out.items)) {
    check(row.id === key && !Object.hasOwn(row,"taskNoteGzip"));
    checkText(row.note ?? "",row.comments ?? []);
  }
  const bytes = size(out);
  check(bytes <= limit);
  if (bytes < MiB - 65536) return out;
  for (const [key,row] of Object.entries(out.items)) {
    if (typeof row.note !== "string") continue;
    text.push([key,row.note,row.comments ?? []]);
    delete row.note;
    delete row.comments;
  }
  check(text.length <= 5000 && size(text) <= limit);
  const stream = new Blob([JSON.stringify(text)]).stream().pipeThrough(new CompressionStream("gzip"));
  const gzip = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = "";
  for (let i=0; i<gzip.length; i+=8192) binary += String.fromCharCode(...gzip.subarray(i,i+8192));
  out.taskTextGzip = btoa(binary);
  check(size(out) <= MiB - 8192);
  return out;
}
