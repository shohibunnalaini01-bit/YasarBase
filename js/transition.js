(() => {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const appRoot = document.body.dataset.appRoot || "./";
  let navigating = false;
  let removeOverlayTimeout;
  const overlay = document.createElement("div");
  overlay.className = "page-transition-overlay";
  overlay.setAttribute("aria-hidden", "true");

  const loader = document.createElement("div");
  loader.className = "page-transition-loader";

  const spinner = document.createElement("div");
  spinner.className = "page-transition-spinner";

  const logoCircle = document.createElement("div");
  logoCircle.className = "page-transition-logo-circle";
  const logo = document.createElement("img");
  logo.src = `${appRoot}assets/logo.png`;
  logo.alt = "";
  logo.width = 56;
  logo.height = 56;
  logoCircle.append(logo);

  const name = document.createElement("p");
  name.className = "page-transition-name";
  name.textContent = "PONDOK PESANTREN AL ANWAR";
  loader.append(spinner, logoCircle, name);
  overlay.append(loader);
  document.body.append(overlay);

  function showOverlay() {
    window.clearTimeout(removeOverlayTimeout);
    if (!overlay.isConnected) document.body.append(overlay);
    overlay.classList.remove("is-hiding");
    overlay.classList.add("is-visible");
  }

  function hideOverlay() {
    overlay.classList.add("is-hiding");
    removeOverlayTimeout = window.setTimeout(() => overlay.remove(), 320);
  }

  if (!reducedMotion) {
    showOverlay();
    window.setTimeout(hideOverlay, 500);
  } else {
    overlay.remove();
  }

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

    if (reducedMotion) {
      window.location.assign(destination.href);
      return;
    }

    showOverlay();
    window.setTimeout(() => window.location.assign(destination.href), 500);
  });
})();
