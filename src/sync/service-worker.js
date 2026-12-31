export function registerAppServiceWorker({
  isLocalDevOrigin = () => false,
  watchUpdates = () => false,
  onUpdateReady = () => window.location.reload()
} = {}) {
  if (!("serviceWorker" in navigator) || location.protocol === "file:") return;
  if (isLocalDevOrigin()) {
    navigator.serviceWorker.getRegistrations?.().then((registrations) => {
      registrations.forEach((registration) => registration.unregister());
    }).catch(() => null);
    return;
  }

  let hadController = Boolean(navigator.serviceWorker.controller);
  let refreshing = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!navigator.serviceWorker.controller || refreshing) return;
    if (!hadController) {
      hadController = true;
      return;
    }
    refreshing = true;
    onUpdateReady();
  });

  const activateWaitingWorker = (registration) => {
    if (registration.waiting && navigator.serviceWorker.controller) {
      registration.waiting.postMessage({ type: "SKIP_WAITING" });
    }
  };

  navigator.serviceWorker.register("./sw.js").then((registration) => {
    activateWaitingWorker(registration);
    registration.update?.().then(() => activateWaitingWorker(registration)).catch(() => null);
    // Updates to the application itself are independent of project changes.
    // Do not interrupt a task editor when a new bundle takes control.
    let lastCheck = performance.now();
    const check = () => {
      if (refreshing || document.hidden || !navigator.onLine || !watchUpdates() ||
          performance.now()-lastCheck < 300000) return;
      lastCheck = performance.now();
      registration.update?.().then(() => activateWaitingWorker(registration)).catch(() => null);
    };
    window.addEventListener("focus",check);
    window.addEventListener("online",check);
    document.addEventListener("visibilitychange",check);
    window.setInterval(check,300000);
    registration.addEventListener("updatefound", () => {
      const worker = registration.installing;
      if (!worker) return;
      worker.addEventListener("statechange", () => {
        if (worker.state === "installed" && navigator.serviceWorker.controller) {
          worker.postMessage({ type: "SKIP_WAITING" });
        }
      });
    });
  }).catch(() => null);
}
