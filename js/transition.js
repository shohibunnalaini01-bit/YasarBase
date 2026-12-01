(() => {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let navigating = false;
  const progress = document.createElement("div");
  progress.className = "page-transition-progress";
  progress.setAttribute("aria-hidden", "true");
  progress.innerHTML = '<span class="page-transition-progress-bar"></span>';
  document.body.append(progress);

  document.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    const clickedElement = event.target instanceof Element ? event.target : null;
    const link = clickedElement?.closest("a.nav-link");
    if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;

    const destination = new URL(link.href, window.location.href);
    if (destination.origin !== window.location.origin) return;
    if (destination.href === window.location.href) {
      event.preventDefault();
      return;
    }

    if (navigating) {
      event.preventDefault();
      return;
    }

    event.preventDefault();
    navigating = true;
    document.body.classList.add("page-leaving");
    progress.classList.add("is-active");

    if (reducedMotion) {
      window.location.assign(destination.href);
      return;
    }

    window.requestAnimationFrame(() => progress.classList.add("is-progressing"));
    window.setTimeout(() => progress.classList.add("is-almost-complete"), 90);
    window.setTimeout(() => {
      progress.classList.add("is-complete");
      window.setTimeout(() => window.location.assign(destination.href), 80);
    }, 150);
  });
})();
