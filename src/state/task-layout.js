// The existing private layout remains the source of truth for both the site and MCP.
export const TASK_LAYOUT_ID = "work-tasks-47a22cbf";

export function isTaskLayout(id) {
  return id === TASK_LAYOUT_ID || /^bp-task-[a-f0-9]{28}$/.test(id);
}

// The placement dialog edits only visible columns. Keep closed columns at
// their original positions when saving the visible order.
export function preserveClosedColumns(previous, visible, containers) {
  const closed = id => !!containers[id]?.origin?.archived;
  const order = visible.filter(id => !closed(id));
  previous.forEach((id,index) => {
    if (closed(id)) order.splice(index,0,id);
  });
  return order;
}

export function taskSearchRecord(item) {
  const number = item?.origin?.number;
  const comments = Array.isArray(item?.comments) ? item.comments.map(c => c?.text) : [];
  return { ...item, note: [item.note, number && "#" + number, ...comments].filter(Boolean).join(" ") };
}
