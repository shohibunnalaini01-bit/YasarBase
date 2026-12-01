(() => {
  const toastTypes = {
    info: { icon: "i", role: "status" },
    warning: { icon: "!", role: "alert" },
    success: { icon: "✓", role: "status" },
    error: { icon: "!", role: "alert" },
  };

  const region = document.createElement("div");
  region.className = "toast-region";
  region.setAttribute("aria-label", "Notifikasi");
  region.setAttribute("aria-live", "polite");
  region.setAttribute("aria-relevant", "additions");
  document.body.append(region);

  function trimToasts() {
    while (region.children.length >= 4) {
      const oldest = [...region.children].find((toast) => !toast.classList.contains("toast-confirm"));
      if (!oldest) return;
      oldest.dispatchEvent(new Event("toast-dismiss"));
      window.clearTimeout(oldest.dismissTimer);
      oldest.remove();
    }
  }

  function dismiss(toast) {
    if (toast.dataset.closing) return;
    toast.dataset.closing = "true";
    window.clearTimeout(toast.dismissTimer);
    toast.classList.add("toast-closing");
    window.setTimeout(() => toast.remove(), 220);
  }

  function createToast(type, title, message, duration) {
    const settings = toastTypes[type];
    if (!settings) throw new TypeError(`Jenis toast tidak dikenal: ${type}`);

    const toast = document.createElement("article");
    toast.className = `toast toast-${type}`;
    toast.setAttribute("role", settings.role);

    const icon = document.createElement("span");
    icon.className = "toast-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = settings.icon;

    const content = document.createElement("div");
    content.className = "toast-content";
    const heading = document.createElement("strong");
    heading.textContent = title;
    const description = document.createElement("p");
    description.textContent = message;
    content.append(heading, description);

    const closeButton = document.createElement("button");
    closeButton.className = "toast-close";
    closeButton.type = "button";
    closeButton.setAttribute("aria-label", "Tutup notifikasi");
    closeButton.textContent = "×";
    closeButton.addEventListener("click", () => {
      toast.dispatchEvent(new Event("toast-dismiss"));
      dismiss(toast);
    });

    toast.append(icon, content, closeButton);
    region.append(toast);
    if (duration !== null) toast.dismissTimer = window.setTimeout(() => dismiss(toast), duration);
    return toast;
  }

  window.showToast = function showToast(type, title, message, duration = 5000) {
    trimToasts();
    return createToast(type, title, message, duration);
  };

  window.confirmToast = function confirmToast(title, message, confirmLabel = "Hapus", cancelLabel = "Batal") {
    if (region.querySelector(".toast-confirm")) return Promise.resolve(false);
    trimToasts();

    return new Promise((resolve) => {
      const previousFocus = document.activeElement;
      const toast = createToast("warning", title, message, null);
      toast.classList.add("toast-confirm");

      const actions = document.createElement("div");
      actions.className = "toast-confirm-actions";
      const confirmButton = document.createElement("button");
      confirmButton.className = "toast-confirm-remove";
      confirmButton.type = "button";
      confirmButton.textContent = confirmLabel;
      const cancelButton = document.createElement("button");
      cancelButton.className = "toast-confirm-cancel";
      cancelButton.type = "button";
      cancelButton.textContent = cancelLabel;
      actions.append(confirmButton, cancelButton);
      toast.querySelector(".toast-content").append(actions);

      let settled = false;
      const finish = (confirmed) => {
        if (settled) return;
        settled = true;
        toast.removeEventListener("toast-dismiss", handleDismiss);
        toast.removeEventListener("keydown", handleKeydown);
        dismiss(toast);
        if (!confirmed && previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
        resolve(confirmed);
      };
      const handleDismiss = () => finish(false);
      const handleKeydown = (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          finish(false);
        }
      };

      toast.addEventListener("toast-dismiss", handleDismiss);
      toast.addEventListener("keydown", handleKeydown);
      confirmButton.addEventListener("click", () => finish(true));
      cancelButton.addEventListener("click", () => finish(false));
      cancelButton.focus();
    });
  };
})();
