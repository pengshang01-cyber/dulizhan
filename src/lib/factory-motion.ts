const entranceThreshold = 0.25;
const counterThreshold = 0.5;
const counterDuration = 1500;
const numbers = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

function count(digits: HTMLElement, release: () => void) {
  const target = Number(digits.dataset.factoryCount);
  if (!Number.isSafeInteger(target) || target < 1) return;

  const counter = document.createElement("span");
  counter.className = "figure-counter";
  counter.setAttribute("aria-hidden", "true");
  counter.textContent = "0";

  let original: Animation | undefined;
  let interim: Animation | undefined;
  let frame = 0;
  function finish() {
    cancelAnimationFrame(frame);
    counter.remove();
    original?.cancel();
    interim?.cancel();
    release();
  }

  try {
    // 动画结束时浏览器自动恢复原数字，即使计数回调中断。
    original = digits.animate(
      [{ opacity: 0 }, { opacity: 0 }],
      counterDuration,
    );
    digits.after(counter);
    interim = counter.animate(
      [{ opacity: 1 }, { opacity: 1 }],
      counterDuration,
    );
    void original.finished.then(finish, finish);
    const start = performance.now();
    const tick = (now: number) => {
      const fraction = Math.max(0, (now - start) / counterDuration);
      if (fraction >= 1) {
        finish();
        return;
      }
      const amount = target * (1 - (1 - fraction) ** 2);
      counter.textContent = numbers.format(
        target === 1 ? Math.floor(amount * 10) / 10 : Math.floor(amount),
      );
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return finish;
  } catch (error) {
    finish();
    throw error;
  }
}

function restoredViewportBottom() {
  try {
    const anchor = document.getElementById(
      decodeURIComponent(location.hash.slice(1)),
    );
    if (anchor)
      return innerHeight + Math.max(0, anchor.getBoundingClientRect().top);
  } catch {
    // 无效的锚点按当前屏幕处理。
  }
  return innerHeight;
}

function activateFactoryMotion(root: HTMLElement) {
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const pending = new Set<HTMLElement>();
  const playing = new Map<HTMLElement, () => void>();
  const figures = root.querySelector<HTMLElement>("[data-factory-figures]");
  const listeners = new AbortController();
  const { signal } = listeners;
  let observer: IntersectionObserver | undefined;
  let scrollFrame = 0;
  let restoreFrame = 0;

  function finishPlaying() {
    for (const finish of playing.values()) finish();
    playing.clear();
  }

  function revealAll() {
    root.removeAttribute("data-factory-motion");
    listeners.abort();
    observer?.disconnect();
    cancelAnimationFrame(scrollFrame);
    cancelAnimationFrame(restoreFrame);
    for (const element of pending) delete element.dataset.factoryPending;
    pending.clear();
    finishPlaying();
  }

  function forget(element: HTMLElement) {
    observer?.unobserve(element);
    pending.delete(element);
    delete element.dataset.factoryPending;
  }

  function enter(element: HTMLElement) {
    const reduced = motion.matches;
    const start: Keyframe = { opacity: 0 };
    const end: Keyframe = { opacity: 1 };
    if (!reduced && element.dataset.factoryEnter !== "fade") {
      const photo = element.hasAttribute("data-factory-photo");
      start.transform = photo
        ? "translateY(40px) scale(.96)"
        : "translateY(40px)";
      end.transform = photo ? "translateY(0) scale(1)" : "translateY(0)";
    }
    const animation = element.animate([start, end], {
      duration: reduced ? 400 : 750,
      delay: Number(element.dataset.factoryEnter) || 0,
      easing: "cubic-bezier(.22,1,.36,1)",
      fill: "backwards",
    });
    playing.set(element, () => animation.cancel());
    const forgetAnimation = () => playing.delete(element);
    void animation.finished.then(forgetAnimation, forgetAnimation);
    // 动画就位之后才切掉隐藏标记，避免露出一帧。
    forget(element);
  }

  function settleRestored() {
    const bottom = restoredViewportBottom();
    finishPlaying();
    for (const element of pending) {
      if (element.getBoundingClientRect().top < bottom) forget(element);
    }
    if (figures && figures.getBoundingClientRect().top < bottom)
      observer?.unobserve(figures);
  }

  function restorePosition() {
    settleRestored();
    cancelAnimationFrame(restoreFrame);
    restoreFrame = requestAnimationFrame(settleRestored);
  }

  try {
    observer = new IntersectionObserver(
      (entries) => {
        try {
          for (const { target, intersectionRatio } of entries) {
            if (!(target instanceof HTMLElement)) continue;
            if (target === figures && intersectionRatio >= counterThreshold) {
              observer?.unobserve(target);
              if (motion.matches) continue;
              for (const digits of target.querySelectorAll<HTMLElement>(
                "[data-factory-count]",
              )) {
                const finish = count(digits, () => playing.delete(digits));
                if (finish) playing.set(digits, finish);
              }
            } else if (
              pending.has(target) &&
              intersectionRatio >= entranceThreshold
            ) {
              enter(target);
            }
          }
        } catch {
          revealAll();
        }
      },
      { threshold: [entranceThreshold, counterThreshold] },
    );

    const bottom = restoredViewportBottom();
    for (const element of root.querySelectorAll<HTMLElement>(
      "[data-factory-enter]",
    )) {
      if (element.getBoundingClientRect().top < bottom) continue;
      observer.observe(element);
      pending.add(element);
      element.dataset.factoryPending = "";
    }
    if (figures && figures.getBoundingClientRect().top >= bottom)
      observer.observe(figures);

    window.addEventListener("error", revealAll, { signal });
    window.addEventListener("unhandledrejection", revealAll, { signal });
    window.addEventListener("beforeprint", revealAll, { signal });
    window.addEventListener("pagehide", finishPlaying, { signal });
    window.addEventListener(
      "pageshow",
      (event) => {
        if (event.persisted) restorePosition();
      },
      { signal },
    );
    window.addEventListener("hashchange", restorePosition, { signal });
    window.addEventListener("popstate", restorePosition, { signal });
    window.addEventListener(
      "scroll",
      () => {
        if (scrollFrame || !pending.size) return;
        scrollFrame = requestAnimationFrame(() => {
          scrollFrame = 0;
          // 拖动滚动条跳过整块时，回看已经滑过的内容直接可见。
          for (const element of pending) {
            if (element.getBoundingClientRect().bottom <= 0) forget(element);
          }
          if (figures && figures.getBoundingClientRect().bottom <= 0)
            observer?.unobserve(figures);
        });
      },
      { passive: true, signal },
    );
    root.addEventListener(
      "focusin",
      (event) => {
        const element =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>("[data-factory-enter]")
            : null;
        if (!element) return;
        forget(element);
        playing.get(element)?.();
      },
      { signal },
    );
    motion.addEventListener("change", finishPlaying, { signal });
    root.dataset.factoryMotion = "";
  } catch {
    revealAll();
  }
}

export function setupFactoryMotion() {
  const root = document.querySelector("main");
  if (
    !root ||
    typeof window.IntersectionObserver !== "function" ||
    typeof window.matchMedia !== "function" ||
    typeof HTMLElement.prototype.animate !== "function"
  )
    return;

  // 等浏览器先恢复滚动位置，首屏和刷新时已经看得到的内容直接显示。
  requestAnimationFrame(() =>
    requestAnimationFrame(() => activateFactoryMotion(root)),
  );
}
