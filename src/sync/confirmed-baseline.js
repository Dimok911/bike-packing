// The editable snapshot and the comparison copy compete for the same quota.
// Keep just the active scope's confirmed JSON. A later local edit may evict
// even a successfully persisted comparison copy. Never share it between tabs.
export function createConfirmedBaseline() {
  let current = null;
  return {
    remember(key, json) { current = { key, json }; },
    read(key, fallback) {
      return JSON.parse(current?.key === key ? current.json : fallback(key));
    },
    clear() { current = null; }
  };
}
