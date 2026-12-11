export function setupFactoryCarousel(root: HTMLElement) {
  const radios = [...root.querySelectorAll<HTMLInputElement>(".hero-radio")];
  const slides = [...root.querySelectorAll<HTMLElement>("[data-slide]")];
  const toggle = root.querySelector<HTMLButtonElement>("[data-hero-rotation]");
  if (radios.length < 2 || slides.length !== radios.length || !toggle) return;

  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let selected = radios.findIndex((radio) => radio.checked);
  let waiting = 0;
  let leaving: HTMLElement | undefined;
  let fade: Animation | undefined;
  let hovering =
    window.matchMedia("(hover: hover)").matches && root.matches(":hover");
  let pressed: number | undefined;
  let visible = !("IntersectionObserver" in window);
  let paused = false;

  function clearFade() {
    if (leaving) {
      delete leaving.dataset.heroLeaving;
      leaving.inert = false;
      leaving = undefined;
    }
    fade?.cancel();
    fade = undefined;
  }

  function select(index: number) {
    if (index === selected) return;
    clearFade();
    const previous = slides[selected];
    radios[index].checked = true;
    selected = index;
    if (!previous || motion.matches || typeof previous.animate !== "function")
      return;
    leaving = previous;
    previous.inert = true;
    previous.dataset.heroLeaving = "";
    const transition = previous.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 500,
      easing: "ease-in-out",
      fill: "forwards",
    });
    fade = transition;
    void transition.finished.then(
      () => {
        if (fade === transition) clearFade();
      },
      () => {
        if (fade === transition) clearFade();
      },
    );
  }

  function schedule() {
    window.clearTimeout(waiting);
    if (
      paused ||
      hovering ||
      pressed !== undefined ||
      !visible ||
      motion.matches ||
      document.hidden ||
      root.contains(document.activeElement)
    )
      return;
    waiting = window.setTimeout(() => {
      select((selected + 1) % radios.length);
      schedule();
    }, 6000);
  }

  radios.forEach((radio, index) =>
    radio.addEventListener("change", () => {
      if (radio.checked) select(index);
      schedule();
    }),
  );
  root.addEventListener("pointerenter", (event) => {
    if (event.pointerType === "mouse") {
      hovering = true;
      schedule();
    }
  });
  root.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "mouse") {
      hovering = false;
      schedule();
    }
  });
  root.addEventListener(
    "pointerdown",
    (event) => {
      if (event.pointerType === "touch") {
        pressed = event.pointerId;
        schedule();
      }
    },
    { passive: true },
  );
  const release = (event: PointerEvent) => {
    if (pressed === event.pointerId) {
      pressed = undefined;
      schedule();
    }
  };
  window.addEventListener("pointerup", release, { passive: true });
  window.addEventListener("pointercancel", release, { passive: true });
  root.addEventListener("focusin", schedule);
  root.addEventListener("focusout", () => queueMicrotask(schedule));
  document.addEventListener("visibilitychange", schedule);

  if ("IntersectionObserver" in window) {
    new IntersectionObserver(
      ([entry]) => {
        visible = entry.intersectionRatio >= 0.35;
        schedule();
      },
      { threshold: 0.35 },
    ).observe(root);
  }
  toggle.addEventListener("click", () => {
    paused = !paused;
    toggle.toggleAttribute("data-hero-paused", paused);
    toggle.setAttribute(
      "aria-label",
      (paused ? toggle.dataset.resumeLabel : toggle.dataset.pauseLabel) ?? "",
    );
    schedule();
  });
  const respectMotion = () => {
    toggle.hidden = motion.matches;
    if (motion.matches) clearFade();
    schedule();
  };
  motion.addEventListener("change", respectMotion);
  respectMotion();
}
