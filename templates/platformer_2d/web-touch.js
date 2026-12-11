// Loaded from the game pack after Godot starts; no network requests are needed.
window.installPlatformerTouch = function (notify, endless = false) {
  if (!navigator.maxTouchPoints && !matchMedia("(any-pointer: coarse)").matches) return null;

  const host = document.createElement("div");
  host.id = "platformer-touch";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
    <style>
      :host {
        position: fixed; inset: 0; z-index: 2; pointer-events: none;
        color: white; font: 600 15px/1.3 system-ui, sans-serif;
        -webkit-user-select: none; user-select: none;
      }
      .top, .bottom {
        position: absolute; left: max(12px, env(safe-area-inset-left));
        right: max(12px, env(safe-area-inset-right));
        display: flex; align-items: center; justify-content: space-between; gap: 12px;
      }
      .top { top: max(8px, env(safe-area-inset-top)); }
      .bottom { bottom: max(12px, env(safe-area-inset-bottom)); }
      p { margin: 0; max-width: 31ch; padding: 5px 8px; background: #172936dd; border-radius: 6px; }
      .directions { display: flex; gap: 8px; }
      button {
        pointer-events: auto; touch-action: none; min-width: 56px; min-height: 52px;
        border: 2px solid #cee5ef; border-radius: 12px; color: white;
        background: #193140e8; font: inherit; padding: 0 14px; -webkit-tap-highlight-color: transparent;
      }
      .directions button { font-size: 22px; }
      button.active { background: #9ce3d6; color: #132b36; }
      button[data-action="restart"] { min-height: 44px; }
    </style>
    <div class="top">
      <p role="status">Hold an arrow to move. Tap Jump to clear gaps.</p>
      <button type="button" data-action="restart">Restart</button>
    </div>
    <div class="bottom">
      <div class="directions">
        <button type="button" data-action="left" aria-label="Move left">←</button>
        <button type="button" data-action="right" aria-label="Move right">→</button>
      </div>
      <button type="button" data-action="jump">Jump</button>
    </div>`;
  if (endless) {
    root.querySelector(".directions").remove();
    root.querySelector(".bottom").style.justifyContent = "flex-end";
    root.querySelector('[data-action="jump"]').textContent = "Start run";
    root.querySelector('[role="status"]').textContent = "Tap Start run. Jump to clear each gap.";
  }
  document.body.append(host);
  const held = new Map();
  const buttons = root.querySelectorAll("button");
  function update() {
    const actions = new Set(held.values());
    for (const button of buttons) button.classList.toggle("active", actions.has(button.dataset.action));
    notify("move", Number(actions.has("right")) - Number(actions.has("left")));
  }
  function release(event) {
    if (held.delete(event.pointerId)) update();
  }
  function reset() {
    held.clear();
    update();
  }
  function acceptsInput() {
    return !document.hidden && window.studioPlayableAd?.visible !== false;
  }
  for (const button of buttons) {
    const action = button.dataset.action;
    button.addEventListener("pointerdown", event => {
      event.preventDefault();
      if (!acceptsInput()) return;
      button.setPointerCapture(event.pointerId);
      held.set(event.pointerId, action);
      update();
      if (action === "jump" || action === "restart") notify(action, 1);
    });
    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("lostpointercapture", release);
    // Keyboard and assistive activation may produce a click without any pointer.
    button.addEventListener("click", event => {
      if (event.detail === 0 && acceptsInput() && (action === "jump" || action === "restart")) notify(action, 1);
    });
    button.addEventListener("contextmenu", event => event.preventDefault());
  }
  window.addEventListener("platformer-ad-hidden", reset);
  window.addEventListener("blur", reset);
  document.addEventListener("visibilitychange", reset);
  return {
    started() { root.querySelector('[data-action="jump"]').textContent = "Jump"; },
    finish(message) {
      const status = root.querySelector('[role="status"]');
      if (status.textContent !== message) status.textContent = message;
    },
    destroy() {
      window.removeEventListener("platformer-ad-hidden", reset);
      window.removeEventListener("blur", reset);
      document.removeEventListener("visibilitychange", reset);
      host.remove();
    },
  };
};
