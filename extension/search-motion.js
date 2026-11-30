export const motionParams = {
  "dock.expand": { duration: 340, easing: [0.22, 1, 0.36, 1] },
  "dock.controls": { duration: 180, delay: 60, distance: 8 },
  "results.enter": { duration: 260, distance: 18 },
};
const runs = new Map();
const reduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
function animate(id, node, frames, options) {
  runs.get(id)?.cancel();
  if (!node || reduce()) return;
  const a = node.animate(frames, { fill: "none", ...options });
  runs.set(id, a);
  return a;
}
export function setupDock({ onDismiss, onFocus }) {
  const panel = document.querySelector(".search-panel"),
    surface = document.querySelector(".dock-surface"),
    input = document.querySelector("#search"),
    field = document.querySelector(".searchbox"),
    controls = document.querySelector(".dock-controls"),
    results = document.querySelector("#search-section");
  let expanded = false,
    leaveTimer;
  function setExpanded(next) {
    if (expanded === next) return;
    clearTimeout(leaveTimer);
    const hint = field.querySelector("kbd");
    const oldW = surface.getBoundingClientRect().width,
      oldX = field.getBoundingClientRect().left,
      oldHintX = hint.getBoundingClientRect().left;
    runs.get("dock.field")?.cancel();
    runs.get("dock.hint")?.cancel();
    expanded = next;
    panel.classList.toggle("is-expanded", next);
    input.setAttribute("aria-expanded", String(!results.hidden));
    controls.inert = !next;
    controls.setAttribute("aria-hidden", String(!next));
    const newW = panel.getBoundingClientRect().width,
      newX = field.getBoundingClientRect().left,
      p = motionParams["dock.expand"];
    // Keep round corners and vertical strokes constant while the surface expands.
    // Sample the visible width above, so a reversal continues from the current frame.
    const ratio = oldW / newW;
    const frames = Array.from({ length: 25 }, (_, i) => {
      const offset = i / 24,
        scale = ratio + (1 - ratio) * offset;
      return {
        offset,
        transform: `scaleX(${scale})`,
        borderRadius: `${10 / scale}px / 10px`,
        borderLeftWidth: `${1 / scale}px`,
        borderRightWidth: `${1 / scale}px`,
      };
    });
    animate("dock.surface", surface, frames, {
      duration: p.duration,
      easing: `cubic-bezier(${p.easing})`,
    });
    animate(
      "dock.field",
      field,
      [
        { transform: `translateX(${oldX - newX}px)` },
        { transform: "translateX(0)" },
      ],
      { duration: p.duration, easing: `cubic-bezier(${p.easing})` },
    );
    const hintDelta = oldHintX - hint.getBoundingClientRect().left;
    animate(
      "dock.hint",
      hint,
      [
        { transform: `translateX(${hintDelta}px)` },
        { transform: "translateX(0)" },
      ],
      { duration: p.duration, easing: `cubic-bezier(${p.easing})` },
    );
    if (next) {
      const c = motionParams["dock.controls"];
      animate(
        "dock.controls",
        controls,
        [
          { opacity: 0, transform: `translateX(${c.distance}px)` },
          { opacity: 1, transform: "translateX(0)" },
        ],
        {
          duration: c.duration,
          delay: c.delay,
          easing: "ease-out",
          fill: "backwards",
        },
      );
    }
  }
  function showResults(show) {
    const was = !results.hidden;
    if (show) setExpanded(true);
    results.hidden = !show;
    panel.classList.toggle("has-results", show);
    input.setAttribute("aria-expanded", String(show));
    if (show && !was) {
      const p = motionParams["results.enter"];
      animate(
        "results.enter",
        results,
        [
          { opacity: 0, transform: `translateY(${p.distance}px)` },
          { opacity: 1, transform: "translateY(0)" },
        ],
        { duration: p.duration, easing: "cubic-bezier(.22,1,.36,1)" },
      );
    }
  }
  panel.addEventListener("pointerenter", () => setExpanded(true));
  panel.addEventListener("pointerleave", () => {
    leaveTimer = setTimeout(() => {
      if (!panel.contains(document.activeElement) && results.hidden)
        setExpanded(false);
    }, 180);
  });
  panel.addEventListener("focusin", () => {
    setExpanded(true);
  });
  panel.addEventListener("pointerdown", (e) => {
    if (!e.target.closest("button") && !results.contains(e.target)) {
      setExpanded(true);
      input.focus();
      onFocus();
    }
  });
  input.addEventListener("focus", () => onFocus());
  panel.addEventListener("focusout", () => {
    leaveTimer = setTimeout(() => {
      if (
        !panel.contains(document.activeElement) &&
        !panel.matches(":hover") &&
        results.hidden
      )
        setExpanded(false);
    }, 100);
  });
  document.addEventListener("pointerdown", (e) => {
    if (!panel.contains(e.target)) {
      onDismiss();
      setExpanded(false);
    }
  });
  document.addEventListener("keydown", (e) => {
    if (
      e.key === "/" &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !e.isComposing &&
      !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)
    ) {
      e.preventDefault();
      setExpanded(true);
      input.focus();
    }
    if (e.key === "Escape" && expanded) {
      e.preventDefault();
      if (!results.hidden) {
        input.focus();
        onDismiss();
      } else {
        document.activeElement.blur();
        setExpanded(false);
      }
    }
  });
  controls.inert = true;
  controls.setAttribute("aria-hidden", "true");
  const api = {
    showResults,
    setExpanded,
    replay(id, p) {
      motionParams[id] = { ...motionParams[id], ...p };
      if (id === "dock.expand") {
        setExpanded(false);
        requestAnimationFrame(() => setExpanded(true));
      } else if (id === "dock.controls") {
        setExpanded(true);
        const c = motionParams[id];
        animate(
          id,
          controls,
          [
            { opacity: 0, transform: `translateX(${c.distance}px)` },
            { opacity: 1, transform: "none" },
          ],
          { duration: c.duration, delay: c.delay },
        );
      } else if (id === "results.enter") {
        input.value ||= "图标";
        onFocus();
        showResults(false);
        requestAnimationFrame(() => showResults(true));
      }
    },
    update(id, p) {
      motionParams[id] = { ...motionParams[id], ...p };
    },
  };
  if (new URL(location.href).searchParams.has("motion"))
    window.shelfMotion = api;
  return api;
}
