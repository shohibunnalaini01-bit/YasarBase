(() => {
  const LEGACY_DATA_KEY = "al_anwar_dashboard_data";
  const PAGE_SIZE = 6;

  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[character]);
  }

  function readInitialRecords(config) {
    const stored = localStorage.getItem(config.storageKey);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (!Array.isArray(parsed)) throw new TypeError(`Data ${config.title} di localStorage harus berupa daftar.`);
      return parsed;
    }

    const legacy = localStorage.getItem(LEGACY_DATA_KEY);
    if (legacy) {
      const oldRecords = JSON.parse(legacy)[config.legacyKey || config.key];
      if (Array.isArray(oldRecords)) {
        return oldRecords.map((record, index) => ({
          ...record,
          id: record.id || `${config.key}-legacy-${index}`,
        }));
      }
    }

    return JSON.parse(JSON.stringify(config.records));
  }

  window.initPortalCrud = function initPortalCrud(config) {
    const tableHead = document.querySelector("#module-table-head");
    const tableBody = document.querySelector("#module-table-body");
    const tableFooter = document.querySelector(".table-footer");
    const tableTitle = document.querySelector(".table-title");
    const addButton = document.createElement("button");
    addButton.className = "button-primary table-add-button";
    addButton.type = "button";
    addButton.setAttribute("aria-label", `Tambah ${config.itemLabel}`);
    addButton.innerHTML = '<span aria-hidden="true">＋</span> Tambah';
    const canMutate = config.canMutate !== false;
    const canAdd = config.canAdd ?? canMutate;
    const canEdit = config.canEdit ?? canMutate;
    const canDelete = config.canDelete ?? canMutate;
    const showDetailAction = Boolean(config.showDetailAction);
    const hasActionColumn = canEdit || canDelete || showDetailAction;
    const readOnlyMessage = config.readOnlyMessage || "Perubahan data hanya dapat dilakukan oleh Superadmin.";
    addButton.hidden = !canAdd;
    const dialog = document.querySelector("#record-dialog");
    const form = document.querySelector("#record-form");
    const fieldsContainer = document.querySelector("#form-fields");
    const dialogTitle = document.querySelector("#dialog-title");
    const dialogError = document.querySelector("#dialog-error");
    const recordIdInput = document.querySelector("#record-id");
    const storageKey = `al-anwar-${config.key}-v1`;
    const recordIdKey = config.recordIdKey || "id";
    const tableColumns = config.tableColumns || config.columns;
    const detailDialog = document.createElement("dialog");
    detailDialog.className = "record-dialog read-only-dialog";
    detailDialog.setAttribute("aria-labelledby", `${config.key}-detail-title`);
    const detailContent = document.createElement("div");
    detailContent.className = "read-only-content";
    const detailHeading = document.createElement("div");
    detailHeading.className = "dialog-heading";
    const detailHeadingCopy = document.createElement("div");
    const detailEyebrow = document.createElement("p");
    detailEyebrow.className = "eyebrow";
    detailEyebrow.textContent = config.group;
    const detailTitle = document.createElement("h2");
    detailTitle.id = `${config.key}-detail-title`;
    detailTitle.textContent = `Detail ${config.itemLabel}`;
    detailHeadingCopy.append(detailEyebrow, detailTitle);
    const closeDetailButton = document.createElement("button");
    closeDetailButton.className = "dialog-close";
    closeDetailButton.type = "button";
    closeDetailButton.setAttribute("aria-label", "Tutup");
    closeDetailButton.textContent = "×";
    detailHeading.append(detailHeadingCopy, closeDetailButton);
    const detailFields = document.createElement("dl");
    detailFields.className = "read-only-fields";
    const detailActions = document.createElement("div");
    detailActions.className = "dialog-actions";
    const closeDetailAction = document.createElement("button");
    closeDetailAction.className = "button-secondary";
    closeDetailAction.type = "button";
    closeDetailAction.textContent = "Tutup";
    detailActions.append(closeDetailAction);
    detailContent.append(detailHeading, detailFields, detailActions);
    detailDialog.append(detailContent);
    document.body.append(detailDialog);

    const records = config.supabaseTable
      ? []
      : readInitialRecords({ ...config, storageKey });
    const filterKey = config.tabKey || config.columns.find((column) => column.key === "status")?.key;
    const tableControls = document.createElement("div");
    tableControls.className = "table-controls";
    tableTitle.insertAdjacentElement("afterend", tableControls);

    let activeTab = "";
    let currentPage = 1;
    let editingId = null;
    let deleteConfirmationPending = false;
    let autoCodeGenerationRequest = 0;
    let autoCodeRefreshTimer = 0;

    function save() {
      localStorage.setItem(storageKey, JSON.stringify(records));
    }

    function normalizeRecord(record) {
      return config.normalizeRecord ? config.normalizeRecord(record) : record;
    }

    async function generateAutoCode(values) {
      const autoCode = config.autoCode;
      return window.generateSequentialCode({
        table: config.supabaseTable,
        column: autoCode.field,
        prefix: typeof autoCode.prefix === "function" ? autoCode.prefix(values) : autoCode.prefix,
        digits: autoCode.digits,
        filters: typeof autoCode.filters === "function" ? autoCode.filters(values) : autoCode.filters,
      });
    }

    async function refreshAutoCode() {
      const autoCode = config.autoCode;
      const requestId = ++autoCodeGenerationRequest;
      const values = Object.fromEntries(new FormData(form).entries());
      const code = await generateAutoCode(values);
      if (requestId !== autoCodeGenerationRequest || editingId) return;
      const codeInput = [...fieldsContainer.querySelectorAll("input")]
        .find((input) => input.name === autoCode.field);
      if (codeInput) codeInput.value = code;
    }

    async function loadSupabaseRecords() {
      const client = window.portalSupabaseClient;
      if (!client) throw new Error("Koneksi Supabase belum tersedia.");

      const { data, error } = await client
        .from(config.supabaseTable)
        .select(config.selectColumns || "*")
        .order(config.orderBy || "created_at", { ascending: config.orderAscending === true });
      if (error) throw error;
      records.splice(
        0,
        records.length,
        ...data
          .filter((record) => !config.filterRecord || config.filterRecord(record))
          .map(normalizeRecord),
      );
    }

    function getFilteredRecords() {
      const query = tableControls.querySelector("#table-search").value.trim().toLocaleLowerCase("id");
      return records.filter((record) => {
        const selectedValue = filterKey ? String(record[filterKey] ?? "") : "";
        if (activeTab && selectedValue !== activeTab) return false;
        if (!query) return true;
        return Object.entries(record)
          .filter(([key]) => !config.searchExcludeKeys?.includes(key))
          .some(([, value]) => String(value ?? "").toLocaleLowerCase("id").includes(query));
      });
    }

    function renderTabs() {
      const values = filterKey
        ? [...new Set(records
          .map((record) => String(record[filterKey] ?? "").trim())
          .filter(Boolean))]
        : [];
      if (!values.includes(activeTab)) activeTab = "";
      tableControls.innerHTML = `
        <div class="table-controls-row">
          ${filterKey ? `
            <div class="table-tabs" role="tablist" aria-label="Filter ${escapeHTML(config.title)}">
              <button class="table-tab${activeTab === "" ? " table-tab-active" : ""}" type="button" role="tab" aria-selected="${activeTab === ""}" data-tab-value="">
                Semua data
              </button>
              ${values.map((value) => `
                <button class="table-tab${activeTab === value ? " table-tab-active" : ""}" type="button" role="tab" aria-selected="${activeTab === value}" data-tab-value="${escapeHTML(value)}">
                  ${escapeHTML(value)}
                </button>
              `).join("")}
            </div>
          ` : ""}
          <label class="table-live-search">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4 4"/></svg>
            <input id="table-search" type="search" placeholder="Cari semua data..." aria-label="Cari semua data" value="${escapeHTML(tableControls.querySelector("#table-search")?.value || "")}">
          </label>
          <button class="table-export-button" type="button" data-table-action="export">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M4 20h16"/></svg>
            Export
          </button>
        </div>
      `;
      if (canAdd) tableControls.querySelector(".table-controls-row").append(addButton);
    }

    function renderPagination(filtered, totalPages) {
      const pages = Array.from({ length: totalPages }, (_, index) => index + 1);
      const visiblePages = pages.length <= 5
        ? pages
        : pages.filter((page) => page === 1 || page === totalPages || Math.abs(page - currentPage) <= 1);

      tableFooter.innerHTML = `
        <nav class="table-pagination" aria-label="Navigasi halaman tabel">
          <button type="button" data-page="${currentPage - 1}" aria-label="Halaman sebelumnya"${currentPage === 1 ? " disabled" : ""}>‹</button>
          ${visiblePages.map((page, index) => {
            const previousPage = visiblePages[index - 1];
            const gap = previousPage && page - previousPage > 1 ? "<span class=\"pagination-gap\">…</span>" : "";
            return `${gap}<button type="button" data-page="${page}"${page === currentPage ? " class=\"pagination-active\" aria-current=\"page\"" : ""}>${page}</button>`;
          }).join("")}
          <button type="button" data-page="${currentPage + 1}" aria-label="Halaman selanjutnya"${currentPage === totalPages ? " disabled" : ""}>›</button>
        </nav>
      `;
    }

    function getStatusTone(status) {
      const value = String(status ?? "").toLocaleLowerCase("id");
      if (value.includes("boyong") || value.includes("alumni") || value.includes("nonaktif")) return "inactive";
      if (value.includes("cuti") || value.includes("evaluasi")) return "warning";
      if (value.includes("aktif") || value.includes("berjalan")) return "active";
      return "neutral";
    }

    function renderTableCell(record, column) {
      const combinedValue = column.combineKeys
        ?.map((key) => String(record[key] ?? "").trim())
        .filter(Boolean)
        .join(", ");
      const rawValue = column.formatValue
        ? String(column.formatValue(record) ?? "")
        : combinedValue || String(record[column.key] ?? "");
      const value = column.displayMap?.[rawValue] ?? rawValue;
      if (column.id) {
        return `<td><button class="record-id-button" type="button" data-action="detail" aria-label="Lihat detail ${escapeHTML(config.itemLabel)} ${escapeHTML(value)}" title="Klik untuk melihat detail">${escapeHTML(value)}</button></td>`;
      }

      if (column.badge === "gender" || column.badge === "status") {
        const normalized = String(record[column.key] ?? "").trim().toLocaleLowerCase("id");
        const isMale = ["putra", "laki-laki", "laki laki"].includes(normalized);
        const isFemale = ["putri", "perempuan"].includes(normalized);
        const badgeLabel = column.badge === "gender"
          ? (isMale ? "L" : isFemale ? "P" : value)
          : value;
        const tone = column.badge === "gender"
          ? (isMale ? "gender-putra" : isFemale ? "gender-putri" : "neutral")
          : getStatusTone(value);
        return `<td><span class="record-badge record-badge-${tone}"><span class="record-badge-dot"></span>${escapeHTML(badgeLabel)}</span></td>`;
      }

      if (column.avatar || column.key === "nama") {
        const nameParts = String(value).trim().split(/\s+/).filter(Boolean);
        const initials = nameParts.slice(0, 2).map((part) => Array.from(part)[0] || "").join("").toLocaleUpperCase("id");
        return `<td><span class="table-person-cell"><span class="table-person-avatar" aria-hidden="true">${escapeHTML(initials || "—")}</span><strong>${escapeHTML(value || "—")}</strong></span></td>`;
      }

      return `<td>${escapeHTML(value)}</td>`;
    }

    function openDetails(record) {
      detailFields.replaceChildren();
      config.fields.filter((field) => field.type !== "hidden" && field.label).forEach((field) => {
        const row = document.createElement("div");
        row.className = "read-only-row";
        const label = document.createElement("dt");
        label.textContent = field.label;
        const value = document.createElement("dd");
        const fieldValue = field.type === "password"
          ? "Disamarkan"
          : (field.displayMap?.[record[field.key]] ?? record[field.key]);
        value.textContent = String(fieldValue ?? "").trim() || "—";
        row.append(label, value);
        detailFields.append(row);
      });
      detailDialog.showModal();
    }

    function render() {
      const focusedControlId = tableControls.contains(document.activeElement)
        ? document.activeElement.id
        : "";
      const selectionStart = document.activeElement instanceof HTMLInputElement
        ? document.activeElement.selectionStart
        : null;
      renderTabs();
      const filtered = getFilteredRecords();
      const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
      currentPage = Math.min(currentPage, totalPages);
      const pageRecords = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

      tableHead.innerHTML = `${tableColumns.map((column) => `<th scope="col">${escapeHTML(column.label)}</th>`).join("")}${hasActionColumn ? '<th class="table-actions-heading" scope="col">Aksi</th>' : ""}`;

      if (!pageRecords.length) {
        const message = records.length
          ? "Pencarian tidak menemukan data."
          : (canAdd ? "Belum ada data. Tambahkan data pertama untuk memulai." : "Data belum tersedia.");
        tableBody.innerHTML = `<tr><td class="empty-state" colspan="${tableColumns.length + (hasActionColumn ? 1 : 0)}">${message}</td></tr>`;
      } else {
        tableBody.innerHTML = pageRecords.map((record) => `
          <tr data-record-id="${escapeHTML(record[recordIdKey])}" data-status-tone="${getStatusTone(record.status)}">
            ${tableColumns.map((column) => renderTableCell(record, column)).join("")}
            ${hasActionColumn ? `<td class="table-actions">
              ${showDetailAction ? `<button class="row-action" type="button" data-action="detail" aria-label="Lihat profil ${escapeHTML(config.itemLabel)}" title="Detail / Profil">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>
              </button>` : ""}
              ${canEdit ? `
              <button class="row-action" type="button" data-action="edit" aria-label="Ubah data" title="Ubah data">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="m16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg>
              </button>
              ` : ""}
              ${canDelete ? `
              <button class="row-action row-action-delete" type="button" data-action="delete" aria-label="Hapus data" title="${escapeHTML(config.preventDelete?.(record) || "Hapus data")}"${config.preventDelete?.(record) ? " disabled" : ""}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5"/></svg>
              </button>
              ` : ""}
            </td>` : ""}
          </tr>
        `).join("");
      }

      renderPagination(filtered, totalPages);

      if (focusedControlId) {
        const restoredControl = tableControls.querySelector(`#${focusedControlId}`);
        restoredControl?.focus();
        if (restoredControl instanceof HTMLInputElement && selectionStart !== null) {
          restoredControl.setSelectionRange(selectionStart, selectionStart);
        }
      }
    }

    async function openDialog(record = null) {
      if (record ? !canEdit : !canAdd) {
        window.showToast("warning", "Aksi tidak diizinkan", readOnlyMessage);
        return;
      }
      window.clearTimeout(autoCodeRefreshTimer);
      autoCodeGenerationRequest += 1;
      editingId = record?.[recordIdKey] || null;
      recordIdInput.value = editingId || "";
      dialogTitle.textContent = record ? `Ubah ${config.itemLabel}` : `Tambah ${config.itemLabel}`;
      document.querySelector("#dialog-eyebrow").textContent = config.group;
      dialogError.hidden = true;
      const values = Object.fromEntries(config.fields.map((field) => [
        field.key,
        record?.[field.key] ?? field.value ?? "",
      ]));
      if (!record && config.autoCode) {
        try {
          values[config.autoCode.field] = await generateAutoCode(values);
        } catch (error) {
          window.showToast("error", "Gagal membuat kode otomatis", error.message);
          return;
        }
      }
      fieldsContainer.innerHTML = config.fields.map((field) => {
        const inputId = `field-${config.key}-${field.key}`;
        const storedValue = values[field.key] ?? "";
        const value = field.type === "password" && record ? "" : (field.valueMap?.[storedValue] ?? storedValue);
        const requiredAttribute = field.required === false || (record && field.requiredOnEdit === false) ? "" : " required";
        if (field.type === "hidden") {
          return `<input id="${escapeHTML(inputId)}" name="${escapeHTML(field.key)}" type="hidden" value="${escapeHTML(value)}">`;
        }
        const readonlyAttribute = field.readonly || field.key === config.autoCode?.field ? " readonly" : "";
        if (field.type === "select") {
          const options = field.options || [];
          return `
            <label class="dialog-field" for="${escapeHTML(inputId)}">
              <span>${escapeHTML(field.label)}</span>
              <select id="${escapeHTML(inputId)}" name="${escapeHTML(field.key)}" data-initial-value="${escapeHTML(value)}"${requiredAttribute}>
                <option value=""${value ? "" : " selected"}>${escapeHTML(field.placeholder || `Pilih ${field.label.toLocaleLowerCase("id")}`)}</option>
                ${options.map((option) => {
                  const optionValue = typeof option === "string" ? option : option.value;
                  const optionLabel = typeof option === "string" ? option : option.label;
                  return `<option value="${escapeHTML(optionValue)}"${String(value) === String(optionValue) ? " selected" : ""}>${escapeHTML(optionLabel)}</option>`;
                }).join("")}
              </select>
            </label>
          `;
        }
        if (field.type === "textarea") {
          return `
            <label class="dialog-field" for="${escapeHTML(inputId)}">
              <span>${escapeHTML(field.label)}</span>
              <textarea id="${escapeHTML(inputId)}" name="${escapeHTML(field.key)}" rows="${field.rows || 3}" placeholder="${escapeHTML(field.placeholder || "")}"${requiredAttribute}>${escapeHTML(value)}</textarea>
            </label>
          `;
        }
        return `
          <label class="dialog-field" for="${escapeHTML(inputId)}">
            <span>${escapeHTML(field.label)}</span>
            <input id="${escapeHTML(inputId)}" name="${escapeHTML(field.key)}" type="${escapeHTML(field.type || "text")}" placeholder="${escapeHTML(field.placeholder || "")}" value="${escapeHTML(value)}"${readonlyAttribute}${requiredAttribute}>
          </label>
        `;
      }).join("");
      if (!record && config.autoCode?.watchField) {
        const watchedField = [...fieldsContainer.querySelectorAll("input")]
          .find((input) => input.name === config.autoCode.watchField);
        const scheduleAutoCodeRefresh = () => {
          window.clearTimeout(autoCodeRefreshTimer);
          autoCodeRefreshTimer = window.setTimeout(() => refreshAutoCode().catch((error) => {
            dialogError.textContent = `Gagal membuat kode otomatis: ${error.message}`;
            dialogError.hidden = false;
          }), 250);
        };
        watchedField?.addEventListener("input", scheduleAutoCodeRefresh);
        watchedField?.addEventListener("change", scheduleAutoCodeRefresh);
      }
      dialog.showModal();
      fieldsContainer.querySelector("input:not([readonly]), select, textarea")?.focus();
    }

    function closeDialog() {
      if (dialog.open) dialog.close();
    }

    function exportRecords() {
      const rows = [
        config.columns.map((column) => column.label),
        ...getFilteredRecords().map((record) => config.columns.map((column) => record[column.key] ?? "")),
      ];
      const csv = rows.map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(",")).join("\r\n");
      const file = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
      const downloadUrl = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = `data-${config.key}.csv`;
      link.click();
      URL.revokeObjectURL(downloadUrl);
    }

    addButton.addEventListener("click", () => {
      openDialog().catch((error) => window.showToast("error", "Gagal membuka formulir", error.message));
    });
    tableControls.addEventListener("input", (event) => {
      if (event.target.id !== "table-search") return;
      currentPage = 1;
      render();
    });
    tableControls.addEventListener("click", (event) => {
      const tab = event.target.closest("[data-tab-value]");
      if (tab) {
        activeTab = tab.dataset.tabValue;
        currentPage = 1;
        render();
        return;
      }

      const action = event.target.closest("[data-table-action]");
      if (!action) return;
      if (action.dataset.tableAction === "export") {
        exportRecords();
      }
    });
    tableBody.addEventListener("click", async (event) => {
      const actionButton = event.target.closest("[data-action]");
      if (!actionButton) return;
      const row = actionButton.closest("[data-record-id]");
      const record = records.find((item) => String(item[recordIdKey]) === row?.dataset.recordId);
      if (!record) return;

      if (actionButton.dataset.action === "detail") {
        if (config.onDetail) config.onDetail(record);
        else openDetails(record);
        return;
      }

      if (actionButton.dataset.action === "edit") {
        if (!canEdit) {
          window.showToast("warning", "Aksi tidak diizinkan", readOnlyMessage);
          return;
        }
        openDialog(record);
        return;
      }

      if (actionButton.dataset.action === "delete") {
        if (!canDelete) {
          window.showToast("warning", "Aksi tidak diizinkan", readOnlyMessage);
          return;
        }
        const deleteBlockedMessage = config.preventDelete?.(record);
        if (deleteBlockedMessage) {
          window.showToast("warning", "Aksi tidak diizinkan", deleteBlockedMessage);
          return;
        }
        if (deleteConfirmationPending) return;
        deleteConfirmationPending = true;
        let confirmed = false;
        try {
          confirmed = await window.confirmToast(
            "Konfirmasi penghapusan",
            `Hapus ${config.itemLabel.toLocaleLowerCase("id")} ini?`,
          );
        } finally {
          deleteConfirmationPending = false;
        }
        if (!confirmed) return;

        try {
          if (config.supabaseTable) {
            const { data, error } = await window.portalSupabaseClient
              .from(config.supabaseTable)
              .delete()
              .eq(recordIdKey, record[recordIdKey])
              .select(recordIdKey)
              .single();
            if (error) throw error;
            if (!data) throw new Error("Data tidak ditemukan atau akses ditolak.");
          }

          const recordIndex = records.indexOf(record);
          if (recordIndex < 0) return;
          records.splice(recordIndex, 1);
          if (!config.supabaseTable) save();
        } catch (error) {
          window.showToast("error", "Gagal menghapus data", error.message);
          return;
        }
        render();
        window.showToast("success", "Data berhasil dihapus", `${config.itemLabel} telah dihapus dari daftar.`);
      }
    });
    tableFooter.addEventListener("click", (event) => {
      const pageButton = event.target.closest("[data-page]");
      if (!pageButton || pageButton.disabled) return;
      currentPage = Number(pageButton.dataset.page);
      render();
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (editingId ? !canEdit : !canAdd) {
        window.showToast("warning", "Aksi tidak diizinkan", readOnlyMessage);
        return;
      }
      if (!form.reportValidity()) return;
      const submitButton = form.querySelector('button[type="submit"]');
      if (submitButton.disabled) return;
      submitButton.disabled = true;
      window.clearTimeout(autoCodeRefreshTimer);
      autoCodeGenerationRequest += 1;

      const formValues = new FormData(form);
      const nextValues = Object.fromEntries(config.fields.map((field) => {
        const value = String(formValues.get(field.key) || "");
        return [field.key, field.type === "password" ? value : value.trim()];
      }).filter(([key, value]) => !(editingId && config.fields.find((field) => field.key === key)?.type === "password" && !value)));
      if (!editingId && config.autoCode) {
        try {
          nextValues[config.autoCode.field] = await generateAutoCode(Object.fromEntries(formValues.entries()));
          const codeInput = [...fieldsContainer.querySelectorAll("input")]
            .find((input) => input.name === config.autoCode.field);
          if (codeInput) codeInput.value = nextValues[config.autoCode.field];
        } catch (error) {
          dialogError.textContent = `Gagal membuat kode otomatis: ${error.message}`;
          dialogError.hidden = false;
          submitButton.disabled = false;
          return;
        }
      }
      if (Object.values(nextValues).some((value) => !value)) {
        dialogError.textContent = "Semua kolom wajib diisi.";
        dialogError.hidden = false;
        submitButton.disabled = false;
        return;
      }

      const existing = editingId
        ? records.find((record) => String(record[recordIdKey]) === String(editingId))
        : null;

      try {
        if (config.supabaseTable) {
          const query = existing
            ? window.portalSupabaseClient.from(config.supabaseTable).update(nextValues).eq(recordIdKey, existing[recordIdKey])
            : window.portalSupabaseClient.from(config.supabaseTable).insert(nextValues);
          const { data, error } = await query.select(config.returnColumns || "*").single();
          if (error) throw error;
          if (!data) throw new Error("Data gagal disimpan.");

          const savedRecord = normalizeRecord(data);
          if (existing) Object.assign(existing, savedRecord);
          else records.unshift(savedRecord);
        } else {
          if (existing) Object.assign(existing, nextValues);
          else records.unshift({ ...nextValues, id: `${config.key}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}` });
          save();
        }

        closeDialog();
        currentPage = 1;
        render();
        window.showToast("success", "Berhasil disimpan", `${config.itemLabel} berhasil ${existing ? "diperbarui" : "ditambahkan"}.`);
      } catch (error) {
        dialogError.textContent = `Gagal menyimpan data: ${error.message}`;
        dialogError.hidden = false;
      } finally {
        submitButton.disabled = false;
      }
    });

    document.querySelector("#cancel-dialog").addEventListener("click", closeDialog);
    document.querySelector("#close-dialog").addEventListener("click", closeDialog);
    closeDetailButton.addEventListener("click", () => detailDialog.close());
    closeDetailAction.addEventListener("click", () => detailDialog.close());
    detailDialog.addEventListener("click", (event) => {
      if (event.target === detailDialog) detailDialog.close();
    });
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) closeDialog();
    });
    dialog.addEventListener("close", () => {
      window.clearTimeout(autoCodeRefreshTimer);
      autoCodeGenerationRequest += 1;
      form.reset();
      fieldsContainer.replaceChildren();
      dialogError.hidden = true;
      editingId = null;
    });

    if (config.supabaseTable) {
      loadSupabaseRecords()
        .then(render)
        .catch((error) => {
          tableBody.innerHTML = `<tr><td class="empty-state" colspan="${tableColumns.length + 1}">Data santri gagal dimuat.</td></tr>`;
          window.showToast("error", "Gagal memuat data santri", error.message);
        });
    } else {
      render();
    }
  };
})();
