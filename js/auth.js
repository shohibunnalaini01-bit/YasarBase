(() => {
  const PORTAL_TRANSITION_KEY = "al-anwar-portal-transition";
  const SESSION_STORAGE_KEY = "al-anwar-user-session";
  const LEGACY_SESSION_KEYS = [SESSION_STORAGE_KEY, "yasar_user", "currentUser", "user"];
  const appRoot = document.body.dataset.appRoot || "./";
  const authPage = document.body.dataset.auth;
  const supabase = window.portalSupabaseClient;
  const loginForm = document.querySelector("#login-form");
  const errorMessage = document.querySelector("#login-error");
  const ROLE_LABELS = Object.freeze({
    superadmin: "Superadmin",
    admin_kepesantrenan: "Admin Kepesantrenan",
    admin_formal: "Admin Sekolah Formal Pusat",
    operator_formal: "Admin Lembaga Formal",
    admin_diniyah: "Admin Sekolah Diniyah Pusat",
    operator_diniyah: "Admin Lembaga Diniyah",
    admin_alquran: "Admin Al-Qur'an",
    penguji_alquran: "Penguji Al-Qur'an",
  });
  const ROLE_MENU_ACCESS = Object.freeze({
    superadmin: ["dashboard", "santri", "pengurus", "kamar", "alquran", "perizinan", "formal", "diniyah", "users", "pengumuman"],
    admin_kepesantrenan: ["dashboard", "santri", "kamar", "perizinan"],
    admin_formal: ["dashboard", "santri", "formal"],
    operator_formal: ["santri", "formal"],
    admin_diniyah: ["dashboard", "santri", "diniyah"],
    operator_diniyah: ["santri", "diniyah"],
    admin_alquran: ["dashboard", "santri", "alquran"],
    penguji_alquran: ["alquran"],
  });

  const ANNOUNCEMENT_ALLOWED_TAGS = new Set(["B", "STRONG", "I", "EM", "U", "BR", "P", "DIV"]);
  const ANNOUNCEMENT_BLOCKED_TAGS = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "SVG", "MATH", "TEMPLATE", "NOSCRIPT"]);

  function sanitizeAnnouncementHtml(value) {
    const source = document.createElement("template");
    source.innerHTML = String(value ?? "");
    const safeContent = document.createElement("div");

    function copySafeNodes(nodes, destination) {
      nodes.forEach((node) => {
        if (node.nodeType === Node.TEXT_NODE) {
          destination.append(document.createTextNode(node.textContent));
          return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE || ANNOUNCEMENT_BLOCKED_TAGS.has(node.tagName)) return;
        if (!ANNOUNCEMENT_ALLOWED_TAGS.has(node.tagName)) {
          copySafeNodes(node.childNodes, destination);
          return;
        }

        const element = document.createElement(node.tagName.toLocaleLowerCase("en"));
        destination.append(element);
        copySafeNodes(node.childNodes, element);
      });
    }

    copySafeNodes(source.content.childNodes, safeContent);
    return safeContent.innerHTML;
  }

  window.sanitizeAnnouncementHtml = sanitizeAnnouncementHtml;

  function clearLegacySessions() {
    LEGACY_SESSION_KEYS.forEach((key) => localStorage.removeItem(key));
  }

  clearLegacySessions();
  if (authPage === "guest") sessionStorage.clear();

  function updateCurrentDate() {
    const formattedDate = new Intl.DateTimeFormat("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date());
    document.querySelectorAll("[data-current-date]").forEach((element) => {
      element.textContent = formattedDate;
    });
  }

  if (document.querySelector("[data-current-date]")) {
    updateCurrentDate();
    window.setInterval(updateCurrentDate, 60000);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") updateCurrentDate();
    });
  }

  function getRoleHome(role) {
    if (role === "penguji_alquran") return `${appRoot}pages/alquran.html`;
    if (role === "operator_formal" || role === "admin_formal") return `${appRoot}pages/formal.html`;
    if (role === "operator_diniyah" || role === "admin_diniyah") return `${appRoot}pages/diniyah.html`;
    return `${appRoot}dashboard.html`;
  }

  function showLoginError(message) {
    if (!errorMessage) return;
    errorMessage.textContent = message;
    errorMessage.hidden = false;
  }

  function showPageError(title, error) {
    console.error(title, error);
    if (window.showToast) window.showToast("error", title, error.message);
  }

  async function loadLoginStatistics() {
    const root = document.querySelector("[data-login-stats]");
    if (!root || !supabase) return;
    const numberFormat = new Intl.NumberFormat("id-ID");

    const setText = (selector, value) => {
      const element = root.querySelector(selector);
      if (element) element.textContent = value;
    };
    const setEmpty = (selector, message) => {
      const list = root.querySelector(selector);
      if (!list) return;
      list.innerHTML = "";
      const item = document.createElement("li");
      item.className = "stat-glass-empty";
      item.textContent = message;
      list.append(item);
    };
    const renderList = (selector, items) => {
      const list = root.querySelector(selector);
      if (!list) return;
      list.innerHTML = "";
      if (!items.length) {
        setEmpty(selector, "Belum ada data");
        return;
      }
      items.forEach(({ name, count }) => {
        const row = document.createElement("li");
        const nameSpan = document.createElement("span");
        nameSpan.className = "stat-list-name";
        nameSpan.textContent = name;
        const countSpan = document.createElement("span");
        countSpan.className = "stat-list-count";
        countSpan.textContent = `${numberFormat.format(count)} Murid`;
        row.append(nameSpan, countSpan);
        list.append(row);
      });
    };

    try {
      const { data, error } = await supabase.from("santri").select("*");
      if (error) throw error;
      const rows = data || [];
      const activeRows = rows.filter((row) => String(row.status || "").trim().toLowerCase() === "aktif");
      const genderOf = (row) => String(row.gender ?? row.jenis_kelamin ?? "").trim().toLowerCase();
      const banin = activeRows.filter((row) => genderOf(row) === "putra" || genderOf(row) === "banin").length;
      const banat = activeRows.filter((row) => genderOf(row) === "putri" || genderOf(row) === "banat").length;
      setText("[data-stat-santri-total]", numberFormat.format(activeRows.length));
      setText("[data-stat-banin]", numberFormat.format(banin));
      setText("[data-stat-banat]", numberFormat.format(banat));
    } catch {
      setText("[data-stat-santri-total]", "—");
      setText("[data-stat-banin]", "—");
      setText("[data-stat-banat]", "—");
    }

    try {
      const [lembagaResult, siswaResult] = await Promise.all([
        supabase.from("formal_lembaga").select("*"),
        supabase.from("formal_siswa").select("*"),
      ]);
      if (lembagaResult.error) throw lembagaResult.error;
      if (siswaResult.error) throw siswaResult.error;
      if (!(lembagaResult.data || []).length) {
        setEmpty("[data-stat-formal]", "Belum ada lembaga terdaftar");
      } else {
        const counts = new Map();
        (siswaResult.data || []).forEach((siswa) => {
          counts.set(siswa.lembaga_id, (counts.get(siswa.lembaga_id) || 0) + 1);
        });
        const items = (lembagaResult.data || []).map((lembaga) => ({
          name: lembaga.nama_lembaga || lembaga.nama || "Lembaga",
          count: counts.get(lembaga.id) || 0,
        }));
        renderList("[data-stat-formal]", items);
      }
    } catch {
      setEmpty("[data-stat-formal]", "Gagal memuat data");
    }

    try {
      const [lembagaResult, siswaResult] = await Promise.all([
        supabase.from("diniyah_lembaga").select("*"),
        supabase.from("diniyah_siswa").select("*"),
      ]);
      if (lembagaResult.error) throw lembagaResult.error;
      if (siswaResult.error) throw siswaResult.error;
      if (!(lembagaResult.data || []).length) {
        setEmpty("[data-stat-diniyah]", "Belum ada lembaga terdaftar");
      } else {
        const counts = new Map();
        (siswaResult.data || []).forEach((siswa) => {
          counts.set(siswa.lembaga_id, (counts.get(siswa.lembaga_id) || 0) + 1);
        });
        const items = (lembagaResult.data || []).map((lembaga) => ({
          name: lembaga.nama_lembaga || lembaga.nama || "Lembaga",
          count: counts.get(lembaga.id) || 0,
        }));
        renderList("[data-stat-diniyah]", items);
      }
    } catch {
      setEmpty("[data-stat-diniyah]", "Gagal memuat data");
    }
  }

  let announcementModalOpen = false;
  let announcementModalRequest = 0;

  function loadReminderModals(role) {
    if (authPage !== "protected" || announcementModalOpen) return;
    const sessionRole = String(window.portalUserSession?.role || "").trim().toLocaleLowerCase("id");
    const username = String(window.portalUserSession?.username || "").trim().toLocaleLowerCase("id");
    if (role === "superadmin" || sessionRole === "admin" || sessionRole === "superadmin" || username === "arfat") return;
    const requestId = ++announcementModalRequest;

    supabase
      .from("pengumuman")
      .select("id, judul, isi, kategori, target_roles, created_at")
      .eq("aktif", true)
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (error) throw error;
        const announcements = (data || []).filter((item) => {
          const targets = Array.isArray(item.target_roles) ? item.target_roles : [];
          return targets.includes("all") || targets.includes(role);
        });
        if (requestId !== announcementModalRequest || announcementModalOpen || !announcements.length) return;

        const dateFormat = new Intl.DateTimeFormat("id-ID", {
          day: "numeric",
          month: "long",
          year: "numeric",
        });
        const overlay = document.createElement("div");
        overlay.className = "announcement-modal-overlay";
        const previouslyFocused = document.activeElement;
        overlay.innerHTML = `
          <section class="announcement-modal-card" role="dialog" aria-modal="true" aria-labelledby="announcement-modal-title" tabindex="-1">
            <header class="announcement-modal-header">
              <span class="announcement-modal-icon" aria-hidden="true">!</span>
              <div><p class="announcement-modal-eyebrow">INFORMASI INTERNAL</p><h2 id="announcement-modal-title">Pengumuman untuk Anda</h2></div>
              <button class="announcement-modal-close" type="button" aria-label="Tutup pengumuman">×</button>
            </header>
            <div class="announcement-modal-list" aria-live="polite"></div>
            <footer class="announcement-modal-actions"><button class="button-primary" type="button">Tutup</button></footer>
          </section>
        `;

        const announcementList = overlay.querySelector(".announcement-modal-list");
        announcements.forEach((item) => {
          const categoryClass = item.kategori === "Penting"
            ? "important"
            : item.kategori === "Pengingat" ? "reminder" : "general";
          const card = document.createElement("article");
          card.className = `announcement-modal-item announcement-modal-item-${categoryClass}`;

          const heading = document.createElement("div");
          heading.className = "announcement-modal-item-heading";
          const category = document.createElement("span");
          category.className = "announcement-modal-category";
          category.textContent = item.kategori || "Info Umum";
          heading.append(category);
          if (item.created_at) {
            const date = document.createElement("time");
            date.className = "announcement-modal-date";
            date.dateTime = item.created_at;
            date.textContent = dateFormat.format(new Date(item.created_at));
            heading.append(date);
          }

          const title = document.createElement("h3");
          title.textContent = item.judul || "Pengumuman";
          const message = document.createElement("div");
          message.className = "announcement-modal-message";
          message.innerHTML = sanitizeAnnouncementHtml(item.isi || "");
          card.append(heading, title, message);
          announcementList.append(card);
        });

        const closeModal = () => {
          if (!announcementModalOpen) return;
          announcementModalOpen = false;
          overlay.remove();
          if (previouslyFocused instanceof HTMLElement && previouslyFocused.isConnected) previouslyFocused.focus();
        };
        const closeButton = overlay.querySelector(".announcement-modal-close");
        const closeAction = overlay.querySelector(".announcement-modal-actions button");
        closeButton.addEventListener("click", closeModal);
        closeAction.addEventListener("click", closeModal);
        overlay.addEventListener("click", (event) => {
          if (event.target === overlay) closeModal();
        });
        overlay.addEventListener("keydown", (event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            closeModal();
            return;
          }
          if (event.key !== "Tab") return;
          const focusable = [...overlay.querySelectorAll("button:not(:disabled), a[href], input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex='-1'])")];
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        });
        announcementModalOpen = true;
        document.body.append(overlay);
        closeButton.focus();
      })
      .catch((error) => showPageError("Gagal memuat pengingat", error));
  }

  function getSavedSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
      const session = raw ? JSON.parse(raw) : null;
      return session && typeof session === "object" && !Array.isArray(session) ? session : null;
    } catch {
      return null;
    }
  }

  function getRole(user) {
    const role = String(user?.role || "").trim().toLocaleLowerCase("id");
    const username = String(user?.username || "").trim().toLocaleLowerCase("id");
    if (role === "admin" || role === "superadmin" || username === "arfat") return "superadmin";
    return Object.prototype.hasOwnProperty.call(ROLE_LABELS, role) ? role : "";
  }

  if (!supabase) {
    const error = new Error("Koneksi Supabase tidak tersedia.");
    if (authPage === "protected") {
      showPageError("Autentikasi gagal", error);
      window.location.replace(`${appRoot}index.html`);
    } else {
      showLoginError(error.message);
    }
    return;
  }

  const usernameInput = document.querySelector("#username") || document.querySelector("#email");
  const passwordInput = document.querySelector("#password");
  let loginTransitionStarted = false;

  document.querySelector("#toggle-password")?.addEventListener("click", (event) => {
    const showPassword = passwordInput.type === "password";
    passwordInput.type = showPassword ? "text" : "password";
    event.currentTarget.textContent = showPassword ? "Sembunyikan" : "Lihat";
    event.currentTarget.setAttribute("aria-label", showPassword ? "Sembunyikan password" : "Tampilkan password");
  });

  if (authPage === "guest") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", loadLoginStatistics);
    } else {
      loadLoginStatistics();
    }
  }

  loginForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (loginTransitionStarted) return;

    const submitButton = loginForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    submitButton.setAttribute("aria-busy", "true");
    if (errorMessage) errorMessage.hidden = true;

    try {
      const usernameVal = usernameInput.value.trim();
      const passwordVal = passwordInput.value;

      const { data: user, error } = await supabase
        .from("users")
        .select("id, username, nama, role, lembaga_id, diniyah_lembaga_id")
        .eq("username", usernameVal)
        .eq("password", passwordVal)
        .maybeSingle();

      if (error) throw error;
      if (!user) {
        throw new Error("Username atau password salah.");
      }

      const role = getRole(user);
      if (!role) throw new Error("Role akun belum dikonfigurasi.");

      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ ...user, role }));
      sessionStorage.setItem(PORTAL_TRANSITION_KEY, "1");
      loginTransitionStarted = true;
      window.location.replace(getRoleHome(role));
    } catch (error) {
      showLoginError(error.message || "Tidak dapat masuk. Periksa koneksi dan kredensial Anda.");
      submitButton.disabled = false;
      submitButton.removeAttribute("aria-busy");
    }
  });

  async function initialize() {
    let session = getSavedSession();

    if (authPage === "protected" && !session) {
      window.location.replace(`${appRoot}index.html`);
      return;
    }
    const role = session ? getRole(session) : "";
    if (authPage === "protected") {
      if (session.role !== role) {
        session = { ...session, role };
        sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
      }

      const allowedPages = ROLE_MENU_ACCESS[role] || ["dashboard"];
      const currentPage = document.body.dataset.currentPage;
      if (!allowedPages.includes(currentPage)) {
        window.location.replace(getRoleHome(role));
        return;
      }
    }

    window.portalUserSession = session;
    window.portalUserRole = role;

    const userName = String(session?.nama || session?.username || "Administrator");
    document.querySelectorAll("[data-user-name]").forEach((element) => {
      element.textContent = userName;
    });
    document.querySelectorAll("[data-user-role]").forEach((element) => {
      element.textContent = ROLE_LABELS[role] || "Pengguna";
    });

    const userMenuToggle = document.querySelector("[data-user-menu-toggle]");
    if (userMenuToggle) {
      const userMenu = document.createElement("div");
      userMenu.className = "user-menu";
      userMenuToggle.parentNode.insertBefore(userMenu, userMenuToggle);
      userMenu.append(userMenuToggle);
      userMenuToggle.textContent = userName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toLocaleUpperCase("id");
      userMenuToggle.setAttribute("aria-controls", "user-menu-dropdown");
      const dropdown = document.createElement("div");
      dropdown.className = "user-menu-dropdown";
      dropdown.id = "user-menu-dropdown";
      dropdown.hidden = true;
      dropdown.innerHTML = '<div class="user-menu-identity"><strong data-user-menu-name></strong><small data-user-menu-role></small></div><button class="user-menu-logout" type="button" data-logout>Keluar</button>';
      dropdown.querySelector("[data-user-menu-name]").textContent = userName;
      dropdown.querySelector("[data-user-menu-role]").textContent = ROLE_LABELS[role] || "Pengguna";
      userMenu.append(dropdown);

      const closeUserMenu = (returnFocus = false) => {
        dropdown.hidden = true;
        userMenuToggle.setAttribute("aria-expanded", "false");
        if (returnFocus) userMenuToggle.focus();
      };

      userMenuToggle.addEventListener("click", () => {
        const isOpen = !dropdown.hidden;
        dropdown.hidden = isOpen;
        userMenuToggle.setAttribute("aria-expanded", String(!isOpen));
      });
      document.addEventListener("click", (event) => {
        if (!userMenu.contains(event.target)) closeUserMenu();
      });
      document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && !dropdown.hidden) closeUserMenu(true);
      });
    }

    const currentPage = document.body.dataset.currentPage;
    const sideNavigation = document.querySelector(".side-navigation");
    if (sideNavigation) {
      const permissionLink = document.createElement("a");
      permissionLink.className = "nav-link";
      permissionLink.dataset.nav = "perizinan";
      permissionLink.href = `${appRoot}pages/perizinan.html`;
      permissionLink.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h8l4 4v14H4V3h4Z"/><path d="M8 12h8M8 16h5M15 3v5h5"/></svg><span>Perizinan</span>';
      sideNavigation.querySelector('[data-nav="alquran"]')?.after(permissionLink);
    }
    if (role === "superadmin" && sideNavigation) {
      const settingsHeading = document.createElement("span");
      settingsHeading.className = "nav-group-title";
      settingsHeading.textContent = "PENGATURAN";
      const usersLink = document.createElement("a");
      usersLink.className = "nav-link";
      usersLink.dataset.nav = "users";
      usersLink.href = `${appRoot}pages/users.html`;
      usersLink.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3"/><path d="M5 20c.6-3.3 2.8-5 7-5s6.4 1.7 7 5M19 4v4M17 6h4"/></svg><span>Manajemen Pengguna</span>';
      const announcementsLink = document.createElement("a");
      announcementsLink.className = "nav-link";
      announcementsLink.dataset.nav = "pengumuman";
      announcementsLink.href = `${appRoot}pages/pengumuman.html`;
      announcementsLink.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13V8a2 2 0 0 1 2-2h1l10-3v17L7 17H6a2 2 0 0 1-2-2v-2Z"/><path d="M7 17l2 5h4l-2-6M18 9a4 4 0 0 1 0 4"/></svg><span>Pengumuman &amp; Info</span>';
      sideNavigation.append(settingsHeading, usersLink, announcementsLink);
    }

    const navIconMarkup = Object.freeze({
      dashboard: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>',
      santri: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 20c.5-3.3 2.5-5 6-5s5.5 1.7 6 5M16 5.5a3 3 0 0 1 0 5.8M18 15c1.7.7 2.7 2.3 3 5"/></svg>',
      pengurus: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9.5" cy="7" r="4"/><path d="M3 21v-2a4 4 0 0 1 4-4h5a4 4 0 0 1 4 4v2M20 8v6M23 11h-6"/></svg>',
      kamar: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v13M3 15h18M7 10h3v3H7zM3 20v2M21 20v2"/></svg>',
      alquran: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/><path d="M8 7h8M8 11h8"/></svg>',
      formal: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7M5 9v11h14V9M9 20v-6h6v6M3 21h18"/></svg>',
      diniyah: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5.5A2.5 2.5 0 0 1 5.5 3H20v17H5.5A2.5 2.5 0 0 1 3 17.5zM3 17.5A2.5 2.5 0 0 1 5.5 15H20M8 7h8M8 11h8"/></svg>',
      perizinan: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h8l4 4v14H4V3h4Z"/><path d="M8 12h8M8 16h5M15 3v5h5"/></svg>',
      users: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3"/><path d="M5 20c.6-3.3 2.8-5 7-5s6.4 1.7 7 5M19 4v4M17 6h4"/></svg>',
      pengumuman: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13V8a2 2 0 0 1 2-2h1l10-3v17L7 17H6a2 2 0 0 1-2-2v-2Z"/><path d="M7 17l2 5h4l-2-6M18 9a4 4 0 0 1 0 4"/></svg>',
    });
    document.querySelectorAll("[data-nav]").forEach((link) => {
      const isAllowed = (ROLE_MENU_ACCESS[role] || ["dashboard"]).includes(link.dataset.nav);
      link.hidden = !isAllowed;
      const isCurrent = link.dataset.nav === currentPage;
      link.classList.toggle("nav-link-active", isCurrent);
      if (isCurrent) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
      const label = link.querySelector(":scope > span:not(.formal-nav-chevron)")?.textContent.trim() || link.textContent.trim();
      link.dataset.sidebarTooltip = label;
      link.removeAttribute("title");
      if (!link.querySelector(":scope > svg") && navIconMarkup[link.dataset.nav]) {
        link.insertAdjacentHTML("afterbegin", navIconMarkup[link.dataset.nav]);
      }
    });
    sideNavigation?.querySelectorAll(".nav-group-title").forEach((heading) => {
      let next = heading.nextElementSibling;
      let hasVisibleLink = false;
      while (next && !next.classList.contains("nav-group-title")) {
        if (next.matches("[data-nav]") && !next.hidden) hasVisibleLink = true;
        next = next.nextElementSibling;
      }
      heading.hidden = !hasVisibleLink;
    });
    sideNavigation?.querySelectorAll(".formal-nav-item, .formal-nav-group").forEach((item) => {
      item.dataset.sidebarTooltip = item.textContent.trim();
      item.removeAttribute("title");
    });
    sideNavigation?.querySelectorAll(".nav-group-title").forEach((heading, index) => {
      const section = document.createElement("section");
      section.className = "nav-section";
      section.hidden = heading.hidden;

      const toggle = document.createElement("button");
      toggle.className = "nav-group-toggle";
      toggle.type = "button";
      toggle.setAttribute("aria-expanded", "true");
      const label = document.createElement("span");
      label.className = "nav-group-label";
      label.textContent = heading.textContent;
      toggle.append(label);
      toggle.dataset.sidebarTooltip = label.textContent;

      const content = document.createElement("div");
      content.className = "nav-group-content";
      content.id = `sidebar-nav-group-${index}`;
      toggle.setAttribute("aria-controls", content.id);
      let next = heading.nextElementSibling;
      while (next && !next.classList.contains("nav-group-title")) {
        const current = next;
        next = next.nextElementSibling;
        content.append(current);
      }
      section.append(toggle, content);
      heading.replaceWith(section);

      toggle.addEventListener("click", () => {
        const isExpanded = toggle.getAttribute("aria-expanded") === "true";
        toggle.setAttribute("aria-expanded", String(!isExpanded));
        content.hidden = isExpanded;
      });
    });

    loadReminderModals(role);
    document.addEventListener("click", (event) => {
      if (event.target.closest("[data-formal-view], .alquran-tab, [data-go-schedule]")) {
        window.setTimeout(() => loadReminderModals(role), 0);
      }
    });

    if (authPage === "protected" && sessionStorage.getItem(PORTAL_TRANSITION_KEY) === "1") {
      sessionStorage.removeItem(PORTAL_TRANSITION_KEY);
      window.showToast?.("success", "Login Berhasil", `Selamat datang kembali, ${userName}.`);
    }

    document.querySelectorAll("[data-logout]").forEach((button) => {
      button.addEventListener("click", () => {
        button.disabled = true;
        sessionStorage.clear();
        clearLegacySessions();
        window.location.replace(`${appRoot}index.html`);
      });
    });

    document.querySelectorAll(".sidebar .logout-button").forEach((button) => {
      if (!button.querySelector("svg")) {
        button.insertAdjacentHTML("afterbegin", '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 17l5-5-5-5M15 12H3M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/></svg>');
      }
      [...button.childNodes].forEach((child) => {
        if (child.nodeType !== Node.TEXT_NODE || !child.textContent.trim()) return;
        const label = document.createElement("span");
        label.className = "logout-label";
        label.textContent = child.textContent.trim();
        child.replaceWith(label);
      });
    });

    const sidebar = document.querySelector("#sidebar");
    const overlay = document.querySelector("#sidebar-overlay");
    const menuToggle = document.querySelector("#menu-toggle");
    const isMobileSidebar = () => window.matchMedia("(max-width: 900px)").matches;
    if (!isMobileSidebar() && localStorage.getItem("al-anwar-sidebar-collapsed") === "true") {
      document.body.classList.add("sidebar-collapsed");
    }

    const updateSidebarToggle = () => {
      const drawerOpen = Boolean(sidebar?.classList.contains("sidebar-open"));
      const isMobile = isMobileSidebar();
      const isExpanded = isMobile ? drawerOpen : !document.body.classList.contains("sidebar-collapsed");
      const label = isMobile
        ? (isExpanded ? "Tutup menu" : "Buka menu")
        : (isExpanded ? "Ciutkan sidebar" : "Perluas sidebar");
      menuToggle?.setAttribute("aria-label", label);
      menuToggle?.setAttribute("title", label);
      menuToggle?.setAttribute("aria-expanded", String(isExpanded));
      const showSidebarTooltips = !isMobile && document.body.classList.contains("sidebar-collapsed");
      sideNavigation?.querySelectorAll("[data-sidebar-tooltip]").forEach((item) => {
        if (showSidebarTooltips) item.title = item.dataset.sidebarTooltip;
        else item.removeAttribute("title");
      });
    };
    const closeMenu = () => {
      sidebar?.classList.remove("sidebar-open");
      overlay?.classList.remove("overlay-visible");
      menuToggle?.setAttribute("aria-expanded", "false");
      updateSidebarToggle();
    };

    menuToggle?.addEventListener("click", () => {
      if (!isMobileSidebar()) {
        document.body.classList.toggle("sidebar-collapsed");
        localStorage.setItem("al-anwar-sidebar-collapsed", String(document.body.classList.contains("sidebar-collapsed")));
        updateSidebarToggle();
        return;
      }
      if (sidebar?.classList.contains("sidebar-open")) {
        closeMenu();
        return;
      }
      sidebar?.classList.add("sidebar-open");
      overlay?.classList.add("overlay-visible");
      menuToggle.setAttribute("aria-expanded", "true");
      updateSidebarToggle();
    });
    document.querySelector("#sidebar-close")?.addEventListener("click", closeMenu);
    overlay?.addEventListener("click", closeMenu);
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && sidebar?.classList.contains("sidebar-open")) {
        closeMenu();
        menuToggle?.focus();
      }
    });
    window.addEventListener("resize", () => {
      if (!isMobileSidebar()) closeMenu();
      document.body.classList.toggle("sidebar-collapsed", !isMobileSidebar() && localStorage.getItem("al-anwar-sidebar-collapsed") === "true");
      updateSidebarToggle();
    });
    updateSidebarToggle();
  }

  initialize().catch((error) => {
    showPageError("Gagal memulai sesi aplikasi", error);
    if (authPage === "protected") window.location.replace(`${appRoot}index.html`);
    else showLoginError("Terjadi kesalahan saat memuat halaman.");
  });
})();
