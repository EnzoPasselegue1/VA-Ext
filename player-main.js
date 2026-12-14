// Autoplay helpers, player side, in the page's own world (player.js can't reach the players' code):
// - start the next episode by itself (JW Player, or the <video>);
// - keep the full screen through the next episode.
//
// Full screen:
// The next episode swaps the player iframe in place (content.js): a player in full screen would
// lose it. So while autoplay is on (player.js sets data-va-fs on <html>), the player's full screen
// requests go to the voiranime page, which puts the frame around the player in full screen
// instead: it stays when the iframe inside is replaced.

(() => {
  if (window.top === window) return;
  const relay = () => document.documentElement.getAttribute("data-va-fs") === "1";
  const ask = (what) => {
    window.top.postMessage({ vaFs: what }, "*");
    return Promise.resolve();
  };

  for (const [proto, names] of [
    [Element.prototype, ["requestFullscreen", "webkitRequestFullscreen", "webkitRequestFullScreen"]],
    [HTMLVideoElement.prototype, ["webkitEnterFullscreen", "webkitEnterFullScreen"]],
  ]) {
    for (const name of names) {
      const original = proto[name];
      if (typeof original !== "function") continue;
      proto[name] = function (...args) {
        return relay() ? ask("toggle") : original.apply(this, args);
      };
    }
  }
  for (const name of ["exitFullscreen", "webkitExitFullscreen", "webkitCancelFullScreen"]) {
    const original = Document.prototype[name];
    if (typeof original !== "function") continue;
    Document.prototype[name] = function (...args) {
      // A real full screen of this frame (started before autoplay was on): leave it normally
      if (!relay() || document.fullscreenElement || document.webkitFullscreenElement) return original.apply(this, args);
      return ask("exit");
    };
  }

  // player.js asks to start the episode (autoplay): JW Player loads its stream on play()
  document.addEventListener("va-play", () => {
    try {
      if (typeof window.jwplayer === "function") window.jwplayer().play(true);
    } catch {}
    const v = document.querySelector("video");
    if (v && v.paused) v.play().catch(() => {});
  });
})();
