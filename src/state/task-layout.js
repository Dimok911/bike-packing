// The existing private layout remains the source of truth for both the site and MCP.
export const TASK_LAYOUT_ID = "work-tasks-47a22cbf";

export function isTaskLayout(id) {
  return id === TASK_LAYOUT_ID || /^bp-task-[a-f0-9]{28}$/.test(id);
}

export function taskSearchRecord(item) {
  const number = item?.origin?.number;
  const comments = Array.isArray(item?.comments) ? item.comments.map(c => c?.text) : [];
  return { ...item, note: [item.note, number && "#" + number, ...comments].filter(Boolean).join(" ") };
}
