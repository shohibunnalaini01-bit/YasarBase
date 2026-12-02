(() => {
  if (!["superadmin", "admin_kepesantrenan"].includes(window.portalUserRole)) {
    window.location.replace(`${document.body.dataset.appRoot || "../"}dashboard.html`);
    return;
  }

  const supabase = window.portalSupabaseClient;
  const permissionForm = document.querySelector("#permission-form");
  const permissionTypeForm = document.querySelector("#permission-type-form");
  const permissionTableBody = document.querySelector("#permission-table-body");
  const permissionTypeTableBody = document.querySelector("#permission-type-table-body");
  const permissionError = document.querySelector("#permission-form-error");
  const permissionTypeError = document.querySelector("#permission-type-form-error");
  const studentSelect = document.querySelector("#permission-student");
  const studentSearchInput = document.querySelector("#permission-student-search");
  const studentSuggestions = document.querySelector("#permission-student-suggestions");
  const typeSelect = document.querySelector("#permission-type");
  const startDateInput = document.querySelector("#permission-start-date");
  const durationInput = document.querySelector("#permission-duration");
  const durationField = document.querySelector("#permission-duration-field");
  const untilRecoveredInput = document.querySelector("#permission-until-recovered");
  const returnDatePreview = document.querySelector("#permission-return-date");
  const records = [];
  const types = [];
  const students = [];
  let activeFilter = "Semua";
  let saving = false;

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[character]);
  }

  function localDateValue(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function formatDate(value) {
    if (!value) return "—";
    const date = new Date(`${value}T12:00:00`);
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(date);
  }

  function getReturnDate(dateValue, duration) {
    if (!dateValue || !Number.isInteger(duration) || duration < 1) return null;
    const date = new Date(`${dateValue}T12:00:00`);
    if (Number.isNaN(date.getTime())) return null;
    date.setDate(date.getDate() + duration);
    return localDateValue(date);
  }

  function setError(element, message) {
    element.textContent = message;
    element.hidden = false;
  }

  function showError(title, error) {
    console.error(title, error);
    window.showToast("error", title, error.message || "Terjadi kesalahan yang tidak diketahui.");
  }

  function nextTypeCode() {
    const maxCode = types.reduce((max, type) => {
      const match = String(type.kode_jenis || "").match(/^JP-(\d+)$/i);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0);
    return `JP-${String(maxCode + 1).padStart(2, "0")}`;
  }

  function renderTypeOptions(selectedId = "") {
    typeSelect.innerHTML = `<option value="">Pilih jenis pulang</option>${types.map((type) =>
      `<option value="${escapeHtml(type.id)}">${escapeHtml(type.nama_jenis)}</option>`,
    ).join("")}`;
    if (selectedId) typeSelect.value = selectedId;
  }

  function hideStudentSuggestions() {
    studentSuggestions.hidden = true;
    studentSearchInput.setAttribute("aria-expanded", "false");
  }

  function renderStudentSuggestions() {
    if (studentSelect.value) {
      hideStudentSuggestions();
      return;
    }
    const query = studentSearchInput.value.trim().toLocaleLowerCase("id");
    if (!query) {
      hideStudentSuggestions();
      return;
    }

    const matches = students.filter((student) =>
      [student.nama, student.id_santri]
        .some((value) => String(value || "").toLocaleLowerCase("id").includes(query)),
    ).slice(0, 8);

    studentSuggestions.innerHTML = matches.length
      ? matches.map((student) => `<button class="permission-student-suggestion" type="button" role="option" data-student-id="${escapeHtml(student.id)}">
          <strong>${escapeHtml(student.nama || "Tanpa nama")}</strong>
          <small>${escapeHtml(student.id_santri || "Tanpa ID")}</small>
        </button>`).join("")
      : '<p class="permission-student-no-results" role="option" aria-disabled="true">Santri tidak ditemukan</p>';
    studentSuggestions.hidden = false;
    studentSearchInput.setAttribute("aria-expanded", "true");
  }

  function selectStudent(student) {
    studentSelect.value = student.id;
    studentSearchInput.value = `${student.id_santri || "Tanpa ID"} - ${student.nama || "Tanpa nama"}`;
    studentSearchInput.setCustomValidity("");
    hideStudentSuggestions();
  }

  function renderTypes() {
    document.querySelector("#permission-type-count").textContent = `${types.length} jenis pulang`;
    if (!types.length) {
      permissionTypeTableBody.innerHTML = '<tr><td class="empty-state" colspan="4">Belum ada jenis pulang. Tambahkan jenis pertama.</td></tr>';
      return;
    }

    permissionTypeTableBody.innerHTML = types.map((type) => `
      <tr data-type-id="${escapeHtml(type.id)}">
        <td><span class="permission-code">${escapeHtml(type.kode_jenis)}</span></td>
        <td><strong>${escapeHtml(type.nama_jenis)}</strong></td>
        <td>${escapeHtml(type.keterangan || "—")}</td>
        <td class="permission-row-actions">
          <button class="permission-action-button" type="button" data-type-action="edit">Edit</button>
          <button class="permission-action-button is-danger" type="button" data-type-action="delete">Hapus</button>
        </td>
      </tr>
    `).join("");
  }

  function statusClass(status) {
    if (status === "Sudah Kembali") return "returned";
    if (status === "Terlambat") return "late";
    return "away";
  }

  function renderRecords() {
    const visibleRecords = activeFilter === "Semua"
      ? records
      : records.filter((record) => record.status_izin === activeFilter);
    document.querySelector("#permission-count").textContent =
      `${visibleRecords.length} dari ${records.length} perizinan`;
    if (!visibleRecords.length) {
      permissionTableBody.innerHTML = `<tr><td class="empty-state" colspan="8">${records.length ? "Tidak ada data untuk filter ini." : "Belum ada data perizinan."}</td></tr>`;
      return;
    }

    permissionTableBody.innerHTML = visibleRecords.map((record) => {
      const student = students.find((item) => String(item.id) === String(record.santri_id));
      const type = types.find((item) => String(item.id) === String(record.jenis_id));
      const untilRecovered = record.jumlah_hari === null || record.jumlah_hari === undefined
        || record.tanggal_kembali === null || record.tanggal_kembali === undefined;
      const duration = untilRecovered
        ? '<span class="permission-recovery-badge">Sampai Sembuh</span>'
        : `${escapeHtml(record.jumlah_hari)} hari`;
      const returnDate = untilRecovered
        ? '<span class="permission-recovery-badge">Sampai Sembuh</span>'
        : escapeHtml(formatDate(record.tanggal_kembali));
      const status = record.status_izin || "Sedang Pulang";
      return `<tr data-permission-id="${escapeHtml(record.id)}">
        <td><strong>${escapeHtml(student?.nama || "Santri tidak ditemukan")}</strong><small>${escapeHtml(student?.id_santri || record.santri_id || "—")}</small></td>
        <td>${escapeHtml(type?.nama_jenis || "Jenis tidak ditemukan")}</td>
        <td>${escapeHtml(formatDate(record.tanggal_pulang))}</td>
        <td>${duration}</td>
        <td>${returnDate}</td>
        <td><span class="permission-status permission-status-${statusClass(status)}">${escapeHtml(status)}</span></td>
        <td>${escapeHtml(record.keterangan || "—")}</td>
        <td class="permission-row-actions">
          ${status === "Sedang Pulang" ? '<button class="permission-action-button is-confirm" type="button" data-permission-action="confirm">Konfirmasi Kembali</button>' : ""}
          <button class="permission-action-button" type="button" data-permission-action="edit">Edit</button>
          <button class="permission-action-button is-danger" type="button" data-permission-action="delete">Hapus</button>
        </td>
      </tr>`;
    }).join("");
  }

  async function loadData() {
    if (!supabase) throw new Error("Koneksi Supabase tidak tersedia.");
    const [typesResult, studentsResult, recordsResult] = await Promise.all([
      supabase.from("perizinan_jenis").select("*").order("kode_jenis"),
      supabase.from("santri").select("id, id_santri, nama").order("nama"),
      supabase.from("perizinan_santri").select("*").order("tanggal_pulang", { ascending: false }),
    ]);
    if (typesResult.error) throw typesResult.error;
    if (studentsResult.error) throw studentsResult.error;
    if (recordsResult.error) throw recordsResult.error;

    types.splice(0, types.length, ...(typesResult.data || []));
    students.splice(0, students.length, ...(studentsResult.data || []));
    records.splice(0, records.length, ...(recordsResult.data || []));
    renderTypeOptions(typeSelect.value);
    if (!studentSelect.value && studentSearchInput.value.trim()) renderStudentSuggestions();
    renderTypes();
    renderRecords();
    if (!permissionTypeForm.elements.namedItem("id").value) {
      permissionTypeForm.elements.kode_jenis.value = nextTypeCode();
    }
  }

  function refreshReturnPreview() {
    const untilRecovered = untilRecoveredInput.checked;
    durationField.hidden = untilRecovered;
    durationInput.disabled = untilRecovered;
    durationInput.required = !untilRecovered;
    returnDatePreview.textContent = untilRecovered
      ? "Sampai Sembuh"
      : formatDate(getReturnDate(startDateInput.value, Number(durationInput.value)));
    if (!untilRecovered && (!startDateInput.value || !durationInput.value)) {
      returnDatePreview.textContent = "Pilih tanggal pulang dan lama izin";
    }
  }

  function resetPermissionForm() {
    permissionForm.reset();
    permissionForm.elements.namedItem("id").value = "";
    studentSelect.value = "";
    studentSearchInput.value = "";
    studentSearchInput.setCustomValidity("");
    hideStudentSuggestions();
    startDateInput.value = localDateValue();
    untilRecoveredInput.checked = false;
    document.querySelector("#permission-form-title").textContent = "Tambah Perizinan";
    document.querySelector("#cancel-permission-edit").hidden = true;
    permissionError.hidden = true;
    refreshReturnPreview();
  }

  function editPermission(record) {
    permissionForm.elements.namedItem("id").value = record.id;
    const student = students.find((item) => String(item.id) === String(record.santri_id));
    if (student) selectStudent(student);
    else {
      studentSelect.value = record.santri_id;
      studentSearchInput.value = record.santri_id;
    }
    typeSelect.value = record.jenis_id;
    startDateInput.value = record.tanggal_pulang || localDateValue();
    const untilRecovered = record.jumlah_hari === null || record.jumlah_hari === undefined
      || record.tanggal_kembali === null || record.tanggal_kembali === undefined;
    untilRecoveredInput.checked = untilRecovered;
    durationInput.value = untilRecovered ? "" : record.jumlah_hari;
    permissionForm.elements.status_izin.value = record.status_izin || "Sedang Pulang";
    permissionForm.elements.keterangan.value = record.keterangan || "";
    document.querySelector("#permission-form-title").textContent = "Edit Perizinan";
    document.querySelector("#cancel-permission-edit").hidden = false;
    permissionError.hidden = true;
    refreshReturnPreview();
    document.querySelector("#permission-panel-records").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function resetTypeForm() {
    permissionTypeForm.reset();
    permissionTypeForm.elements.namedItem("id").value = "";
    permissionTypeForm.elements.kode_jenis.value = nextTypeCode();
    document.querySelector("#permission-type-form-title").textContent = "Tambah Jenis Pulang";
    document.querySelector("#cancel-permission-type-edit").hidden = true;
    permissionTypeError.hidden = true;
  }

  function editType(type) {
    permissionTypeForm.elements.namedItem("id").value = type.id;
    permissionTypeForm.elements.kode_jenis.value = type.kode_jenis || "";
    permissionTypeForm.elements.nama_jenis.value = type.nama_jenis || "";
    permissionTypeForm.elements.keterangan.value = type.keterangan || "";
    document.querySelector("#permission-type-form-title").textContent = "Edit Jenis Pulang";
    document.querySelector("#cancel-permission-type-edit").hidden = false;
    permissionTypeError.hidden = true;
    document.querySelector("#permission-panel-types").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  document.querySelectorAll("[data-permission-tab]").forEach((tab) => {
    tab.addEventListener("click", () => {
      const selected = tab.dataset.permissionTab;
      document.querySelectorAll("[data-permission-tab]").forEach((button) => {
        const isSelected = button === tab;
        button.classList.toggle("is-active", isSelected);
        button.setAttribute("aria-selected", String(isSelected));
      });
      document.querySelectorAll(".permission-panel").forEach((panel) => {
        panel.hidden = panel.id !== `permission-panel-${selected}`;
      });
    });
  });

  document.querySelectorAll("[data-permission-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      activeFilter = button.dataset.permissionFilter;
      document.querySelectorAll("[data-permission-filter]").forEach((filter) => {
        filter.classList.toggle("is-active", filter === button);
      });
      renderRecords();
    });
  });

  typeSelect.addEventListener("change", () => {
    const selectedType = types.find((type) => String(type.id) === typeSelect.value);
    untilRecoveredInput.checked = Boolean(selectedType?.nama_jenis?.toLocaleLowerCase("id").includes("sakit"));
    refreshReturnPreview();
  });
  studentSearchInput.addEventListener("input", () => {
    studentSelect.value = "";
    studentSearchInput.setCustomValidity("Pilih santri dari daftar rekomendasi.");
    renderStudentSuggestions();
  });
  studentSearchInput.addEventListener("focus", renderStudentSuggestions);
  studentSearchInput.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      hideStudentSuggestions();
      return;
    }
    if (event.key === "ArrowDown" && !studentSuggestions.hidden) {
      event.preventDefault();
      studentSuggestions.querySelector("button")?.focus();
    }
  });
  studentSuggestions.addEventListener("click", (event) => {
    const option = event.target.closest("[data-student-id]");
    if (!option) return;
    const student = students.find((item) => String(item.id) === option.dataset.studentId);
    if (student) selectStudent(student);
  });
  studentSuggestions.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      hideStudentSuggestions();
      studentSearchInput.focus();
    }
  });
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".permission-student-picker")) hideStudentSuggestions();
  });
  untilRecoveredInput.addEventListener("change", refreshReturnPreview);
  startDateInput.addEventListener("input", refreshReturnPreview);
  durationInput.addEventListener("input", refreshReturnPreview);
  document.querySelector("#cancel-permission-edit").addEventListener("click", resetPermissionForm);
  document.querySelector("#cancel-permission-type-edit").addEventListener("click", resetTypeForm);

  permissionForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    permissionError.hidden = true;
    studentSearchInput.setCustomValidity(
      studentSelect.value ? "" : "Pilih santri dari daftar rekomendasi.",
    );
    if (saving || !permissionForm.reportValidity()) return;

    const id = permissionForm.elements.namedItem("id").value;
    const untilRecovered = untilRecoveredInput.checked;
    const duration = untilRecovered ? null : Number(durationInput.value);
    const returnDate = untilRecovered ? null : getReturnDate(startDateInput.value, duration);
    if (!untilRecovered && (!Number.isInteger(duration) || duration < 1 || !returnDate)) {
      setError(permissionError, "Masukkan jumlah hari izin yang valid.");
      return;
    }

    const values = {
      santri_id: studentSelect.value,
      jenis_id: typeSelect.value,
      tanggal_pulang: startDateInput.value,
      jumlah_hari: duration,
      tanggal_kembali: returnDate,
      status_izin: permissionForm.elements.status_izin.value,
      keterangan: permissionForm.elements.keterangan.value.trim() || null,
    };
    saving = true;
    const submitButton = permissionForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    try {
      const query = id
        ? supabase.from("perizinan_santri").update(values).eq("id", id)
        : supabase.from("perizinan_santri").insert(values);
      const { data, error } = await query.select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Perizinan tidak tersimpan. Periksa hak akses tabel.");
      resetPermissionForm();
      window.showToast("success", "Perizinan tersimpan", "Data perizinan santri berhasil disimpan.");
      await loadData().catch((error) => showError("Perizinan tersimpan, tetapi gagal memuat ulang data", error));
    } catch (error) {
      setError(permissionError, `Gagal menyimpan perizinan: ${error.message}`);
      showError("Gagal menyimpan perizinan", error);
    } finally {
      saving = false;
      submitButton.disabled = false;
    }
  });

  permissionTypeForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    permissionTypeError.hidden = true;
    if (saving || !permissionTypeForm.reportValidity()) return;

    const id = permissionTypeForm.elements.namedItem("id").value;
    const values = {
      kode_jenis: id ? permissionTypeForm.elements.kode_jenis.value.trim() : nextTypeCode(),
      nama_jenis: permissionTypeForm.elements.nama_jenis.value.trim(),
      keterangan: permissionTypeForm.elements.keterangan.value.trim() || null,
    };
    saving = true;
    const submitButton = permissionTypeForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    try {
      const query = id
        ? supabase.from("perizinan_jenis").update(values).eq("id", id)
        : supabase.from("perizinan_jenis").insert(values);
      const { data, error } = await query.select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Jenis pulang tidak tersimpan. Periksa hak akses tabel.");
      resetTypeForm();
      window.showToast("success", "Jenis pulang tersimpan", `${values.nama_jenis} berhasil disimpan.`);
      await loadData().catch((error) => showError("Jenis tersimpan, tetapi gagal memuat ulang data", error));
    } catch (error) {
      setError(permissionTypeError, `Gagal menyimpan jenis pulang: ${error.message}`);
      showError("Gagal menyimpan jenis pulang", error);
    } finally {
      saving = false;
      submitButton.disabled = false;
    }
  });

  permissionTypeTableBody.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-type-action]");
    if (!button || button.disabled) return;
    const row = button.closest("[data-type-id]");
    const type = types.find((item) => String(item.id) === row?.dataset.typeId);
    if (!type) return;
    if (button.dataset.typeAction === "edit") {
      editType(type);
      return;
    }
    if (!window.confirm(`Hapus jenis pulang "${type.nama_jenis}"?`)) return;
    button.disabled = true;
    try {
      const { data, error } = await supabase.from("perizinan_jenis")
        .delete().eq("id", type.id).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Jenis pulang tidak terhapus. Periksa apakah masih digunakan.");
      await loadData();
      window.showToast("success", "Jenis pulang dihapus", `${type.nama_jenis} berhasil dihapus.`);
    } catch (error) {
      showError("Gagal menghapus jenis pulang", error);
    } finally {
      button.disabled = false;
    }
  });

  permissionTableBody.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-permission-action]");
    if (!button || button.disabled) return;
    const row = button.closest("[data-permission-id]");
    const record = records.find((item) => String(item.id) === row?.dataset.permissionId);
    if (!record) return;
    if (button.dataset.permissionAction === "edit") {
      editPermission(record);
      return;
    }
    if (button.dataset.permissionAction === "delete") {
      if (!window.confirm("Hapus data perizinan santri ini?")) return;
      button.disabled = true;
      try {
        const { data, error } = await supabase.from("perizinan_santri")
          .delete().eq("id", record.id).select("id").maybeSingle();
        if (error) throw error;
        if (!data) throw new Error("Data perizinan tidak terhapus.");
        await loadData();
        window.showToast("success", "Perizinan dihapus", "Data perizinan berhasil dihapus.");
      } catch (error) {
        showError("Gagal menghapus perizinan", error);
      } finally {
        button.disabled = false;
      }
      return;
    }

    button.disabled = true;
    try {
      const { data, error } = await supabase.from("perizinan_santri")
        .update({ status_izin: "Sudah Kembali" }).eq("id", record.id).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Status perizinan tidak berhasil diperbarui.");
      await loadData();
      window.showToast("success", "Kepulangan dikonfirmasi", "Status santri diperbarui menjadi Sudah Kembali.");
    } catch (error) {
      showError("Gagal mengonfirmasi kembali", error);
    } finally {
      button.disabled = false;
    }
  });

  typeSelect.innerHTML = '<option value="">Memuat jenis pulang...</option>';
  resetPermissionForm();
  resetTypeForm();
  loadData().catch((error) => {
    showError("Gagal memuat data perizinan", error);
    permissionTableBody.innerHTML = '<tr><td class="empty-state" colspan="8">Data perizinan gagal dimuat.</td></tr>';
    permissionTypeTableBody.innerHTML = '<tr><td class="empty-state" colspan="4">Jenis pulang gagal dimuat.</td></tr>';
  });
})();
