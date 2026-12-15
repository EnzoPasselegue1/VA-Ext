// Run by CheckWorker.java every 15 min: background.js's check, the Drive sync, then the
// friends' news.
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
  await bg.social(); // friend requests and recommendations (social.js)
  chrome.__call("bgDone");
})();
