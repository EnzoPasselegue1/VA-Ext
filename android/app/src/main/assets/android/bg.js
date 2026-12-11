// Run by CheckWorker.java every 15 min: background.js's check, then the Drive sync.
(async () => {
  const bg = vaEnsureBackground();
  try {
    await bg.check();
  } catch (e) {
    console.warn("VA Tracker: check failed", e);
  }
  try {
    await bg.sync();
  } catch (e) {
    console.warn("VA Tracker: sync failed", e);
  }
  chrome.__call("bgDone");
})();
