(() => {
  if (window.portalUserRole !== "superadmin") {
    window.location.replace("../dashboard.html");
    return;
  }

  const supabase = window.portalSupabaseClient;
  const tableBody = document.querySelector("#announcement-table-body");
  const statusText = document.querySelector("#announcement-list-status");
  const dialog = document.querySelector("#announcement-dialog");
  const form = document.querySelector("#announcement-form");
  const formError = document.querySelector("#announcement-form-error");
  const saveButton = form.querySelector('button[type="submit"]');
  const messageEditor = document.querySelector("#announcement-content");
  const records = [];
  const roleLabels = {
    all: "Semua Role",
    admin_kepesantrenan: "Admin Kepesantrenan",
    admin_alquran: "Admin Al-Qur'an",
    penguji_alquran: "Penguji Al-Qur'an",
    admin_formal: "Admin Formal Pusat",
    operator_formal: "Operator Lembaga Formal",
    admin_diniyah: "Admin Diniyah Pusat",
    operator_diniyah: "Operator Lembaga Diniyah",
  };
  const categoryClasses = {
    Pengingat: "reminder",
    Penting: "important",
    "Info Umum": "general",
  };
  let editingId = null;
  let loading = false;

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
  }

  function formatDate(value) {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(date);
  }

  function formatTargets(targets) {
    const normalized = Array.isArray(targets) ? targets : [];
    if (normalized.includes("all")) return ["Semua Role"];
    return normalized.map((role) => roleLabels[role] || role).filter(Boolean);
  }

  function renderRecords() {
    statusText.textContent = `${records.length} pengumuman`;
    if (!records.length) {
      tableBody.innerHTML = '<tr><td class="empty-state" colspan="6">Belum ada pengumuman. Tambahkan pengumuman pertama.</td></tr>';
      return;
    }

    tableBody.innerHTML = records.map((record) => {
      const categoryClass = categoryClasses[record.kategori] || "general";
      const targetBadges = formatTargets(record.target_roles)
        .map((label) => `<span class="announcement-target-badge">${escapeHtml(label)}</span>`)
        .join("");
      const status = record.aktif
        ? '<span class="announcement-status is-active">Aktif</span>'
        : '<span class="announcement-status is-inactive">Nonaktif</span>';
      const toggleLabel = record.aktif ? "Nonaktifkan" : "Aktifkan";
      return `<tr data-announcement-id="${escapeHtml(record.id)}">
        <td><div class="announcement-table-copy"><strong>${escapeHtml(record.judul)}</strong><div class="announcement-table-message">${window.sanitizeAnnouncementHtml(record.isi)}</div></div></td>
        <td><span class="announcement-category-badge category-${categoryClass}">${escapeHtml(record.kategori)}</span></td>
        <td><div class="announcement-target-list">${targetBadges || '<span class="announcement-target-badge">Belum dipilih</span>'}</div></td>
        <td><time datetime="${escapeHtml(record.created_at || "")}">${escapeHtml(formatDate(record.created_at))}</time></td>
        <td>${status}</td>
        <td class="announcement-actions">
          <button class="announcement-action-button" type="button" data-announcement-action="edit" aria-label="Edit ${escapeHtml(record.judul)}">Edit</button>
          <button class="announcement-action-button" type="button" data-announcement-action="toggle" aria-label="${toggleLabel} ${escapeHtml(record.judul)}">${toggleLabel}</button>
          <button class="announcement-action-button is-danger" type="button" data-announcement-action="delete" aria-label="Hapus ${escapeHtml(record.judul)}">Hapus</button>
        </td>
      </tr>`;
    }).join("");
  }

  async function loadRecords() {
    if (loading) return;
    loading = true;
    statusText.textContent = "Memuat pengumuman...";
    try {
      const { data, error } = await supabase
        .from("pengumuman")
        .select("id, judul, isi, kategori, target_roles, dibuat_oleh, aktif, created_at")
        .order("created_at", { ascending: false });
      if (error) throw error;
      records.splice(0, records.length, ...(data || []));
      renderRecords();
    } catch (error) {
      console.error("Gagal memuat pengumuman", error);
      statusText.textContent = "Pengumuman gagal dimuat.";
      tableBody.innerHTML = '<tr><td class="empty-state" colspan="6">Pengumuman gagal dimuat. Periksa koneksi atau hak akses Supabase.</td></tr>';
      window.showToast("error", "Gagal memuat pengumuman", error.message);
    } finally {
      loading = false;
    }
  }

  function openForm(record = null) {
    editingId = record?.id ?? null;
    form.reset();
    formError.hidden = true;
    document.querySelector("#announcement-dialog-title").textContent = record ? "Edit Pengumuman" : "Tambah Pengumuman";
    form.elements.judul.value = record?.judul || "";
    form.elements.kategori.value = record?.kategori || "Pengingat";
    messageEditor.innerHTML = window.sanitizeAnnouncementHtml(record?.isi || "");
    form.elements.isi.value = messageEditor.innerHTML;
    form.elements.aktif.checked = record ? Boolean(record.aktif) : true;

    const selectedTargets = Array.isArray(record?.target_roles) ? record.target_roles : [];
    form.querySelectorAll('input[name="target_roles"]').forEach((input) => {
      input.checked = selectedTargets.includes(input.value);
    });
    dialog.showModal();
    form.elements.judul.focus();
  }

  function setFormError(message) {
    formError.textContent = message;
    formError.hidden = false;
  }

  document.querySelectorAll("[data-announcement-format]").forEach((button) => {
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => {
      messageEditor.focus();
      document.execCommand(button.dataset.announcementFormat, false);
      form.elements.isi.value = window.sanitizeAnnouncementHtml(messageEditor.innerHTML);
    });
  });

  messageEditor.addEventListener("input", () => {
    form.elements.isi.value = window.sanitizeAnnouncementHtml(messageEditor.innerHTML);
    formError.hidden = true;
  });

  messageEditor.addEventListener("paste", (event) => {
    event.preventDefault();
    const clipboard = event.clipboardData;
    if (!clipboard) return;
    const html = clipboard.getData("text/html");
    if (html) {
      document.execCommand("insertHTML", false, window.sanitizeAnnouncementHtml(html));
    } else {
      document.execCommand("insertText", false, clipboard.getData("text/plain"));
    }
  });

  form.querySelectorAll('input[name="target_roles"]').forEach((input) => {
    input.addEventListener("change", (event) => {
      const allRoles = form.querySelector('input[name="target_roles"][value="all"]');
      if (event.currentTarget.value === "all" && event.currentTarget.checked) {
        form.querySelectorAll('input[name="target_roles"]:not([value="all"])').forEach((option) => {
          option.checked = false;
        });
      } else if (event.currentTarget.value !== "all" && event.currentTarget.checked) {
        allRoles.checked = false;
      }
      formError.hidden = true;
    });
  });

  document.querySelector("#add-announcement-button").addEventListener("click", () => openForm());
  document.querySelector("#close-announcement-dialog").addEventListener("click", () => dialog.close());
  document.querySelector("#cancel-announcement-dialog").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    editingId = null;
    form.reset();
    formError.hidden = true;
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity() || saveButton.disabled) return;

    const targetRoles = [...form.querySelectorAll('input[name="target_roles"]:checked')].map((input) => input.value);
    if (!targetRoles.length) {
      setFormError("Pilih setidaknya satu target penerima.");
      return;
    }
    const normalizedTargets = targetRoles.includes("all") ? ["all"] : targetRoles;
    const values = {
      judul: form.elements.judul.value.trim(),
      isi: window.sanitizeAnnouncementHtml(messageEditor.innerHTML).trim(),
      kategori: form.elements.kategori.value,
      target_roles: normalizedTargets,
      aktif: form.elements.aktif.checked,
    };
    if (!values.judul || !messageEditor.textContent.trim()) {
      setFormError("Judul dan isi pengumuman wajib diisi.");
      return;
    }
    if (!Object.prototype.hasOwnProperty.call(categoryClasses, values.kategori)) {
      setFormError("Kategori pengumuman tidak valid.");
      return;
    }

    saveButton.disabled = true;
    formError.hidden = true;
    try {
      let query = supabase.from("pengumuman");
      if (editingId) {
        query = query.update(values).eq("id", editingId);
      } else {
        const session = window.portalUserSession;
        values.dibuat_oleh = session?.nama || session?.username || session?.id || null;
        query = query.insert(values);
      }
      const { data, error } = await query.select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Pengumuman tidak tersimpan. Periksa hak akses tabel.");
      dialog.close();
      window.showToast("success", "Pengumuman tersimpan", `${values.judul} berhasil ${editingId ? "diperbarui" : "ditambahkan"}.`);
      await loadRecords();
    } catch (error) {
      setFormError(`Gagal menyimpan pengumuman: ${error.message}`);
      window.showToast("error", "Gagal menyimpan pengumuman", error.message);
    } finally {
      saveButton.disabled = false;
    }
  });

  tableBody.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-announcement-action]");
    if (!button || button.disabled) return;
    const row = button.closest("[data-announcement-id]");
    const record = records.find((item) => String(item.id) === row?.dataset.announcementId);
    if (!record) return;

    if (button.dataset.announcementAction === "edit") {
      openForm(record);
      return;
    }

    button.disabled = true;
    try {
      if (button.dataset.announcementAction === "toggle") {
        const { data, error } = await supabase
          .from("pengumuman")
          .update({ aktif: !record.aktif })
          .eq("id", record.id)
          .select("id")
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error("Status tidak berubah. Periksa hak akses tabel.");
        record.aktif = !record.aktif;
        renderRecords();
        window.showToast("success", "Status diperbarui", `${record.judul} kini ${record.aktif ? "aktif" : "nonaktif"}.`);
        return;
      }

      if (button.dataset.announcementAction === "delete") {
        const confirmed = await window.confirmToast("Hapus pengumuman", `Hapus “${record.judul}”?`);
        if (!confirmed) return;
        const { data, error } = await supabase
          .from("pengumuman")
          .delete()
          .eq("id", record.id)
          .select("id")
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error("Pengumuman tidak terhapus. Periksa hak akses tabel.");
        records.splice(records.indexOf(record), 1);
        renderRecords();
        window.showToast("success", "Pengumuman dihapus", `${record.judul} berhasil dihapus.`);
      }
    } catch (error) {
      console.error("Gagal mengelola pengumuman", error);
      window.showToast("error", "Gagal mengelola pengumuman", error.message);
    } finally {
      button.disabled = false;
    }
  });

  loadRecords();
})();
