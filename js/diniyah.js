(() => {
  const supabase = window.portalSupabaseClient;
  const role = window.portalUserRole;
  const session = window.portalUserSession || {};
  const isOperator = role === "operator_diniyah";
  const canManage = role === "superadmin" || role === "admin_diniyah";
  const institutionFilter = document.querySelector("#institution-filter");
  const institutionName = document.querySelector("#active-institution-name");
  const academicYearBadge = document.querySelector("#active-academic-year");
  const operationContent = document.querySelector("#formal-operation-content");
  const managementPanel = document.querySelector("#management-panel");
  const operationsPanel = document.querySelector("#operations-panel");
  const formalSidebar = document.querySelector("#formal-sidebar-menu");
  const formalRootToggle = document.querySelector("[data-formal-root-toggle]");
  const addStudentDialog = document.querySelector("#add-student-dialog");
  const tables = {
    institutions: "diniyah_lembaga",
    settings: "diniyah_pengaturan",
    hours: "diniyah_jam_pelajaran",
    teachers: "diniyah_guru",
    subjects: "diniyah_mapel",
    classes: "diniyah_rombel",
    students: "diniyah_siswa",
    schedules: "diniyah_jadwal",
    studentAttendance: "diniyah_absensi_siswa",
    teacherAttendance: "diniyah_absensi_guru",
    calendarHolidays: "diniyah_kalender_libur",
    grades: "diniyah_nilai",
  };
  const codePrefixes = { institution: "LD-", teacher: "GD-", subject: "MD-" };
  const statuses = ["Hadir", "Sakit", "Izin", "Alpa"];
  const days = ["Sabtu", "Minggu", "Senin", "Selasa", "Rabu", "Kamis"];
  const weekdayNames = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
  const state = {
    institutions: [],
    activeInstitutionId: "",
    activeView: "rombel",
    expandedGroup: "master",
    academicYear: "",
    hasAcademicSetting: false,
    settingsId: 1,
    selectedClassId: "",
    eligibleStudents: [],
  };

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
  }

  function notifyError(title, error) {
    console.error(title, error);
    window.showToast?.("error", title, error.message || "Terjadi kesalahan.");
  }

  function notifySuccess(title, message) {
    window.showToast?.("success", title, message);
  }

  function guardAsync(title, callback) {
    return (event) => Promise.resolve()
      .then(() => callback(event))
      .catch((error) => notifyError(title, error));
  }

  function localDateValue() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  }

  function statusChoices(name, selected, dataAttribute, id) {
    return `<div class="formal-status-options">${statuses.map((status) => `<label><input type="radio" name="${escapeHtml(name)}" value="${escapeHtml(status)}" ${selected === status ? "checked" : ""} ${dataAttribute}="${escapeHtml(id)}"><span>${escapeHtml(status)}</span></label>`).join("")}</div>`;
  }

  function getDayName(dateValue) {
    if (!dateValue) return "";
    const [year, month, day] = dateValue.split("-").map(Number);
    const weekday = new Date(year, month - 1, day).getDay();
    return weekdayNames[weekday];
  }

  async function getNonSchoolDay(dateValue) {
    const [year, month, day] = dateValue.split("-").map(Number);
    if (new Date(year, month - 1, day).getDay() === 5) {
      return { kind: "friday", label: "Hari Libur Rutin (Jum'at)" };
    }
    const { data, error } = await institutionQuery(tables.calendarHolidays, "jenis, keterangan")
      .eq("tanggal", dateValue)
      .limit(1);
    if (error) throw error;
    const calendarDay = data?.[0];
    if (!calendarDay) return null;
    return {
      kind: calendarDay.jenis === "Hari Ujian" ? "exam" : "holiday",
      label: calendarDay.keterangan || calendarDay.jenis,
    };
  }

  function renderNonSchoolDay(container, status) {
    const title = status.kind === "friday"
      ? status.label
      : `${status.kind === "exam" ? "Hari Ujian" : "Hari Libur"}: ${status.label}`;
    const description = status.kind === "friday"
      ? "Dihitung Tidak Sekolah. Tidak Ada Kegiatan Belajar Mengajar."
      : status.kind === "exam"
        ? "Dihitung Tidak Sekolah. Absensi tidak tersedia pada tanggal ujian."
        : "Dihitung Tidak Sekolah. Absensi tidak tersedia pada tanggal libur.";
    container.innerHTML = `<div class="formal-non-school-day formal-non-school-${status.kind}" role="status"><strong>${escapeHtml(title)}</strong><p>${escapeHtml(description)}</p></div>`;
  }

  function updateAcademicYearBadge() {
    academicYearBadge.textContent = state.academicYear
      ? `TA ${state.academicYear}`
      : "Tahun ajaran belum diatur";
  }

  function updateFormalNavigation(resetExpansion = true) {
    if (resetExpansion) {
      const activeItem = document.querySelector(`[data-formal-view="${state.activeView}"]`);
      const activeSection = activeItem?.closest("[data-formal-section]");
      state.expandedGroup = activeSection?.dataset.formalSection || "";
      if (activeSection?.dataset.formalSection === "pusat" && !canManage) state.expandedGroup = "";
    }

    document.querySelectorAll("[data-formal-group-toggle]").forEach((button) => {
      const expanded = button.dataset.formalGroupToggle === state.expandedGroup;
      button.setAttribute("aria-expanded", String(expanded));
      const content = document.querySelector(`[data-formal-group-content="${button.dataset.formalGroupToggle}"]`);
      if (content) content.hidden = !expanded;
    });
    document.querySelectorAll("[data-formal-view]").forEach((button) => {
      const selected = button.dataset.formalView === state.activeView;
      button.classList.toggle("formal-nav-item-active", selected);
      if (selected) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    document.querySelector('[data-formal-section="pusat"]').hidden = !canManage;
  }

  function showFormalView(view) {
    if (view === "lembaga" && !canManage) return;
    state.activeView = view;
    const isManagementView = view === "lembaga";
    managementPanel.hidden = !isManagementView;
    operationsPanel.hidden = isManagementView;
    updateFormalNavigation();
    document.querySelector("#sidebar")?.classList.remove("sidebar-open");
    document.querySelector("#sidebar-overlay")?.classList.remove("overlay-visible");
    if (view === "lembaga") renderManagementView().catch((error) => notifyError("Gagal memuat pengaturan pusat", error));
    else renderActiveTab();
  }

  function institutionQuery(table, columns = "*") {
    return supabase.from(table).select(columns).eq("lembaga_id", state.activeInstitutionId);
  }

  function updateInstitutionRows(table, values) {
    return supabase.from(table).update(values).eq("lembaga_id", state.activeInstitutionId);
  }

  function deleteInstitutionRows(table) {
    return supabase.from(table).delete().eq("lembaga_id", state.activeInstitutionId);
  }

  async function loadRows(table, columns = "*", orderBy = "id") {
    const { data, error } = await institutionQuery(table, columns).order(orderBy);
    if (error) throw error;
    return data || [];
  }

  async function setNewInstitutionCode(form) {
    if (form.elements.namedItem("id").value) return;
    const codeInput = form.elements.namedItem("kode_lembaga");
    codeInput.readOnly = true;
    codeInput.value = await window.generateSequentialCode({
      table: tables.institutions,
      column: "kode_lembaga",
      prefix: codePrefixes.institution,
      digits: 2,
    });
  }

  function activeInstitution() {
    return state.institutions.find((item) => String(item.id) === String(state.activeInstitutionId));
  }

  function setInstitutionOptions() {
    const selectedId = isOperator ? String(session.diniyah_lembaga_id || "") : institutionFilter.value;
    institutionFilter.replaceChildren(new Option("Pilih lembaga", ""));
    state.institutions.forEach((item) => {
      institutionFilter.add(new Option(`${item.nama_lembaga} (${item.jenjang})`, item.id));
    });

    state.activeInstitutionId = state.institutions.some((item) => String(item.id) === selectedId)
      ? selectedId
      : "";
    institutionFilter.value = state.activeInstitutionId;
    institutionFilter.disabled = isOperator;
    institutionName.textContent = activeInstitution()?.nama_lembaga || "Pilih lembaga untuk memulai";
  }

  function renderTableRows(rows, columns, actions = "") {
    if (!rows.length) return `<tr><td colspan="${columns.length + (actions ? 1 : 0)}" class="formal-empty">Belum ada data.</td></tr>`;
    return rows.map((row) => `<tr>${columns.map((column) => `<td>${escapeHtml(column(row))}</td>`).join("")}${actions ? `<td>${actions(row)}</td>` : ""}</tr>`).join("");
  }

  function optionMarkup(items, valueKey, label, placeholder, selected = "") {
    return `<option value="">${escapeHtml(placeholder)}</option>${items.map((item) => (
      `<option value="${escapeHtml(item[valueKey])}" ${String(item[valueKey]) === String(selected) ? "selected" : ""}>${escapeHtml(label(item))}</option>`
    )).join("")}`;
  }

  function formValues(form) {
    return Object.fromEntries(new FormData(form).entries());
  }

  function formError(form, error) {
    let node = form.querySelector(".formal-error");
    if (!node) {
      node = document.createElement("p");
      node.className = "formal-error";
      node.setAttribute("role", "alert");
      form.append(node);
    }
    node.textContent = error.message || "Tidak dapat menyimpan data.";
  }

  function clearFormError(form) {
    form.querySelector(".formal-error")?.remove();
  }

  function closeStudentDialog() {
    if (addStudentDialog.open) addStudentDialog.close();
  }

  async function loadInstitutions() {
    const { data, error } = await supabase
      .from(tables.institutions)
      .select("id, kode_lembaga, nama_lembaga, jenjang, kepala_sekolah")
      .order("nama_lembaga");
    if (error) throw error;
    state.institutions = data || [];
    setInstitutionOptions();
    if (canManage) {
      await Promise.all([renderInstitutions(), renderOperators()]);
    }
    await loadAcademicYear();
    updateInstitutionName();
    await renderActiveTab();
  }

  async function loadAcademicYear() {
    const { data, error } = await supabase.from(tables.settings)
      .select("id, tahun_ajaran_aktif")
      .eq("id", state.settingsId)
      .maybeSingle();
    if (error) throw error;
    state.academicYear = data?.tahun_ajaran_aktif || "";
    state.hasAcademicSetting = Boolean(data);
    updateAcademicYearBadge();
  }

  async function renderManagementView() {
    if (!canManage) return;
    await Promise.all([renderInstitutions(), renderOperators()]);
    const form = document.querySelector("#academic-year-form");
    form.elements.namedItem("tahun_ajaran_aktif").value = state.academicYear;
  }

  async function saveAcademicYear(event) {
    event.preventDefault();
    const form = event.currentTarget;
    clearFormError(form);
    const tahun_ajaran_aktif = form.elements.namedItem("tahun_ajaran_aktif").value.trim();
    try {
      const request = state.hasAcademicSetting
        ? supabase.from(tables.settings).update({ tahun_ajaran_aktif }).eq("id", state.settingsId)
        : supabase.from(tables.settings).insert({ id: state.settingsId, tahun_ajaran_aktif });
      const { error } = await request;
      if (error) throw error;
      state.academicYear = tahun_ajaran_aktif;
      state.hasAcademicSetting = true;
      updateAcademicYearBadge();
      notifySuccess("Tahun ajaran diperbarui", `Tahun ajaran aktif: ${tahun_ajaran_aktif}.`);
    } catch (error) {
      formError(form, error);
      notifyError("Gagal menyimpan tahun ajaran", error);
    }
  }

  function updateInstitutionName() {
    const institution = activeInstitution();
    institutionName.textContent = institution
      ? `${institution.nama_lembaga} · ${institution.jenjang}`
      : "Pilih lembaga untuk memulai";
  }

  async function renderInstitutions() {
    const tbody = document.querySelector("#institution-rows");
    if (!tbody) return;
    const institutionForm = document.querySelector("#institution-form");
    if (!institutionForm.elements.namedItem("id").value) {
      await setNewInstitutionCode(institutionForm);
    }
    tbody.innerHTML = renderTableRows(
      state.institutions,
      [
        (row) => row.kode_lembaga,
        (row) => row.nama_lembaga,
        (row) => row.jenjang,
        (row) => row.kepala_sekolah || "—",
      ],
      (row) => `<button class="button-secondary" type="button" data-action="edit-institution" data-id="${escapeHtml(row.id)}">Edit</button> <button class="button-secondary" type="button" data-action="delete-institution" data-id="${escapeHtml(row.id)}">Hapus</button>`,
    );
    tbody.querySelectorAll("[data-action='edit-institution']").forEach((button) => {
      button.addEventListener("click", () => {
        const row = state.institutions.find((item) => String(item.id) === button.dataset.id);
        const form = document.querySelector("#institution-form");
        if (!row || !form) return;
        Object.entries(row).forEach(([key, value]) => {
          if (form.elements.namedItem(key)) form.elements.namedItem(key).value = value ?? "";
        });
        form.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });
  }

  async function renderOperators() {
    const tbody = document.querySelector("#operator-rows");
    const form = document.querySelector("#operator-form");
    if (!tbody || !form) return;
    const select = form.elements.namedItem("diniyah_lembaga_id");
    const selected = select.value;
    select.innerHTML = optionMarkup(state.institutions, "id", (item) => `${item.nama_lembaga} (${item.jenjang})`, "Pilih lembaga", selected);
    const { data, error } = await supabase
      .from("users")
      .select("id, username, nama, role, diniyah_lembaga_id")
      .eq("role", "operator_diniyah")
      .order("nama");
    if (error) throw error;
    const operators = data || [];
    tbody.innerHTML = renderTableRows(
      operators,
      [
        (row) => row.nama,
        (row) => row.username,
        (row) => state.institutions.find((item) => String(item.id) === String(row.diniyah_lembaga_id))?.nama_lembaga || "Lembaga tidak ditemukan",
      ],
      (row) => `<button class="button-secondary" type="button" data-action="edit-operator" data-id="${escapeHtml(row.id)}">Edit</button> <button class="button-secondary" type="button" data-action="delete-operator" data-id="${escapeHtml(row.id)}">Hapus</button>`,
    );
    tbody.querySelectorAll("[data-action='edit-operator']").forEach((button) => {
      button.addEventListener("click", () => {
        const row = operators.find((item) => String(item.id) === button.dataset.id);
        if (!row) return;
        form.elements.namedItem("id").value = row.id;
        form.elements.namedItem("nama").value = row.nama || "";
        form.elements.namedItem("username").value = row.username || "";
        form.elements.namedItem("diniyah_lembaga_id").value = row.diniyah_lembaga_id || "";
        form.elements.namedItem("password").value = "";
        form.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });
  }

  async function saveInstitution(event) {
    event.preventDefault();
    const form = event.currentTarget;
    clearFormError(form);
    const values = formValues(form);
    const id = values.id;
    delete values.id;
    try {
      const request = id
        ? supabase.from(tables.institutions).update(values).eq("id", id)
        : supabase.from(tables.institutions).insert(values);
      const { error } = await request;
      if (error) throw error;
      form.reset();
      await loadInstitutions();
      notifySuccess("Lembaga tersimpan", "Data lembaga diniyah berhasil disimpan.");
    } catch (error) {
      formError(form, error);
      notifyError("Gagal menyimpan lembaga", error);
    }
  }

  async function saveOperator(event) {
    event.preventDefault();
    const form = event.currentTarget;
    clearFormError(form);
    const values = formValues(form);
    const id = values.id;
    const password = String(values.password || "");
    delete values.id;
    delete values.password;
    values.role = "operator_diniyah";
    if ((!id || password) && password.length < 8) {
      formError(form, new Error("Password akun operator wajib minimal 8 karakter."));
      return;
    }
    if (password) values.password = password;
    try {
      const request = id
        ? supabase.from("users").update(values).eq("id", id).eq("role", "operator_diniyah")
        : supabase.from("users").insert(values);
      const { error } = await request;
      if (error) throw error;
      form.reset();
      await renderOperators();
      notifySuccess("Akun operator tersimpan", "Akun operator lembaga berhasil disimpan.");
    } catch (error) {
      formError(form, error);
      notifyError("Gagal menyimpan akun operator", error);
    }
  }

  async function handleManagementAction(action, id) {
    const isInstitution = action === "delete-institution";
    const table = isInstitution ? tables.institutions : "users";
    const message = isInstitution
      ? "Hapus lembaga ini? Penghapusan dapat ditolak jika masih memiliki data akademik."
      : "Hapus akun operator ini?";
    if (!window.confirm(message)) return;
    let request = supabase.from(table).delete().eq("id", id);
    if (action === "delete-operator") request = request.eq("role", "operator_diniyah");
    const { error } = await request;
    if (error) throw error;
    if (isInstitution) await loadInstitutions();
    else await renderOperators();
    notifySuccess("Data dihapus", "Data berhasil dihapus.");
  }

  async function loadTeachers() {
    return loadRows(tables.teachers, "id, lembaga_id, kode_guru, nama_guru, no_hp, status, wajib_hadir_harian", "nama_guru");
  }

  async function loadSubjects() {
    return loadRows(tables.subjects, "id, lembaga_id, kode_mapel, nama_mapel", "nama_mapel");
  }

  async function loadClasses() {
    return loadRows(tables.classes, "id, lembaga_id, nama_kelas, tingkat, wali_kelas_id, tahun_ajaran", "nama_kelas");
  }

  async function loadHours() {
    return loadRows(tables.hours, "id, lembaga_id, urutan, nama_jam, waktu", "urutan");
  }

  function tableActions(editAction, deleteAction, id) {
    return `<button type="button" class="button-secondary" data-action="${editAction}" data-id="${escapeHtml(id)}">Edit</button> <button type="button" class="button-secondary" data-action="${deleteAction}" data-id="${escapeHtml(id)}">Hapus</button>`;
  }

  async function renderRombel() {
    const [classes, teachers] = await Promise.all([loadClasses(), loadTeachers()]);
    if (!classes.some((item) => String(item.id) === String(state.selectedClassId))) state.selectedClassId = "";
    operationContent.innerHTML = `
      <div class="formal-section-heading"><div><h2>Rombel &amp; Siswa</h2><p>Kelola kelas, anggota, serta mutasi dan kenaikan kelas.</p></div></div>
      <form class="formal-form formal-inline-form" id="rombel-form">
        <input type="hidden" name="id">
        <label>Nama kelas<input name="nama_kelas" placeholder="Contoh: VII A" required></label>
        <label>Tingkat<input name="tingkat" placeholder="Contoh: VII" required></label>
        <label>Wali kelas<select name="wali_kelas_id">${optionMarkup(teachers, "id", (item) => item.nama_guru, "Pilih wali kelas (opsional)")}</select></label>
        <label>Tahun ajaran<input name="tahun_ajaran" value="${escapeHtml(state.academicYear)}" placeholder="Atur tahun ajaran aktif di Pengaturan Pusat" readonly required></label>
        <div class="formal-actions"><button class="button-primary" type="submit">Simpan kelas</button><button class="button-secondary" type="reset">Batal</button></div>
      </form>
      <div class="table-scroll"><table><thead><tr><th>Nama kelas</th><th>Tingkat</th><th>Wali kelas</th><th>Tahun ajaran</th><th>Aksi</th></tr></thead><tbody id="class-rows"></tbody></table></div>
      <section class="formal-detail" id="class-detail"></section>`;
    document.querySelector("#class-rows").innerHTML = renderTableRows(
      classes,
      [
        (row) => row.nama_kelas,
        (row) => row.tingkat,
        (row) => teachers.find((teacher) => String(teacher.id) === String(row.wali_kelas_id))?.nama_guru || "—",
        (row) => row.tahun_ajaran,
      ],
      (row) => `<button class="button-secondary" type="button" data-action="detail-class" data-id="${escapeHtml(row.id)}">Detail / Anggota Kelas</button> ${tableActions("edit-class", "delete-class", row.id)}`,
    );
    document.querySelector("#class-rows").addEventListener("click", guardAsync("Gagal memproses rombel", async (event) => {
      const button = event.target.closest("[data-action]");
      if (!button) return;
      const row = classes.find((item) => String(item.id) === button.dataset.id);
      if (!row) return;
      if (button.dataset.action === "edit-class") {
        const form = document.querySelector("#rombel-form");
        Object.entries(row).forEach(([key, value]) => {
          const field = form.elements.namedItem(key);
          if (field) field.value = value ?? "";
        });
        form.scrollIntoView({ behavior: "smooth", block: "center" });
      } else if (button.dataset.action === "detail-class") {
        state.selectedClassId = row.id;
        await renderClassMembers(row, classes);
      } else if (button.dataset.action === "delete-class") {
        if (!window.confirm(`Hapus kelas ${row.nama_kelas}?`)) return;
        const { error } = await deleteInstitutionRows(tables.classes).eq("id", row.id);
        if (error) throw error;
        state.selectedClassId = "";
        await renderRombel();
      }
    }));
    document.querySelector("#rombel-form").addEventListener("submit", (event) => saveInstitutionScopedForm(event, tables.classes, ["wali_kelas_id"]));
    if (state.selectedClassId) {
      const row = classes.find((item) => String(item.id) === String(state.selectedClassId));
      if (row) await renderClassMembers(row, classes);
    }
  }

  async function getClassStudents(classId) {
    const { data: memberships, error } = await institutionQuery(tables.students, "id, lembaga_id, rombel_id, santri_id")
      .eq("rombel_id", classId);
    if (error) throw error;
    if (!memberships?.length) return [];
    const santriIds = memberships.map((item) => item.santri_id);
    const { data: santri, error: santriError } = await supabase
      .from("santri")
      .select("id_santri, nama")
      .in("id_santri", santriIds);
    if (santriError) throw santriError;
    return memberships.map((membership) => ({
      ...membership,
      nama: santri?.find((item) => String(item.id_santri) === String(membership.santri_id))?.nama || "Santri tidak ditemukan",
    }));
  }

  async function renderClassMembers(classRow, classes) {
    const detail = document.querySelector("#class-detail");
    const [students, targetClasses] = await Promise.all([getClassStudents(classRow.id), Promise.resolve(classes.filter((item) => String(item.id) !== String(classRow.id)))]);
    detail.innerHTML = `
      <div class="formal-detail-heading"><div><h3>Anggota ${escapeHtml(classRow.nama_kelas)}</h3><p>Data anggota bersifat baca-saja; siswa dapat dikeluarkan atau dimutasi ke kelas lain.</p></div><button class="button-primary" type="button" data-action="add-student">Tambah Siswa</button></div>
      <div class="table-scroll"><table><thead><tr><th>Nama santri</th><th>Mutasi / Naik Kelas</th><th>Aksi</th></tr></thead><tbody>${students.length ? students.map((student) => `<tr><td>${escapeHtml(student.nama)}</td><td><div class="formal-move-controls"><select aria-label="Pilih kelas tujuan" data-move-target="${escapeHtml(student.santri_id)}">${optionMarkup(targetClasses, "id", (item) => item.nama_kelas, "Pilih kelas tujuan")}</select><button class="button-secondary" type="button" data-action="move-student" data-id="${escapeHtml(student.santri_id)}">Mutasikan</button></div></td><td><button class="button-secondary" type="button" data-action="remove-student" data-id="${escapeHtml(student.santri_id)}">Keluarkan siswa</button></td></tr>`).join("") : '<tr><td colspan="3" class="formal-empty">Belum ada anggota kelas.</td></tr>'}</tbody></table></div>`;
    detail.querySelector("[data-action='add-student']").addEventListener("click", guardAsync("Gagal memuat daftar santri", () => openStudentDialog(classRow.id)));
    detail.onclick = guardAsync("Gagal memproses anggota kelas", async (event) => {
      const button = event.target.closest("[data-action]");
      if (!button) return;
      const santriId = button.dataset.id;
      if (button.dataset.action === "remove-student") {
        if (!window.confirm("Keluarkan santri ini dari sekolah diniyah lembaga?")) return;
        const { error } = await deleteInstitutionRows(tables.students).eq("santri_id", santriId);
        if (error) throw error;
        await renderClassMembers(classRow, classes);
      } else if (button.dataset.action === "move-student") {
        const destination = [...detail.querySelectorAll("[data-move-target]")]
          .find((select) => select.dataset.moveTarget === santriId)?.value;
        if (!destination) {
          window.showToast?.("warning", "Pilih kelas", "Pilih kelas tujuan sebelum memutasi siswa.");
          return;
        }
        const { error } = await updateInstitutionRows(tables.students, { rombel_id: destination }).eq("santri_id", santriId);
        if (error) throw error;
        await renderClassMembers(classRow, classes);
        notifySuccess("Mutasi tersimpan", "Siswa berhasil dipindahkan ke kelas tujuan.");
      }
    });
  }

  async function openStudentDialog(classId) {
    const { data: memberships, error } = await supabase.from(tables.students).select("santri_id");
    if (error) throw error;
    const enrolled = new Set((memberships || []).map((item) => String(item.santri_id)));
    const { data: santri, error: santriError } = await supabase.from("santri").select("id_santri, nama").order("nama");
    if (santriError) throw santriError;
    state.eligibleStudents = (santri || []).filter((item) => !enrolled.has(String(item.id_santri)));
    addStudentDialog.dataset.classId = classId;
    const list = document.querySelector("#eligible-students");
    list.innerHTML = state.eligibleStudents.length
      ? state.eligibleStudents.map((item) => `<label><input type="checkbox" value="${escapeHtml(item.id_santri)}"><span>${escapeHtml(item.nama)} <small>${escapeHtml(item.id_santri)}</small></span></label>`).join("")
      : '<p class="formal-empty">Semua santri sudah terdaftar di lembaga diniyah.</p>';
    document.querySelector("#student-dialog-error").hidden = true;
    addStudentDialog.showModal();
  }

  async function saveAddedStudents() {
    const selected = [...document.querySelectorAll("#eligible-students input:checked")].map((input) => input.value);
    if (!selected.length) {
      document.querySelector("#student-dialog-error").textContent = "Pilih minimal satu santri.";
      document.querySelector("#student-dialog-error").hidden = false;
      return;
    }
    const rows = selected.map((santri_id) => ({
      lembaga_id: state.activeInstitutionId,
      rombel_id: addStudentDialog.dataset.classId,
      santri_id,
    }));
    const { error } = await supabase.from(tables.students).insert(rows);
    if (error) {
      document.querySelector("#student-dialog-error").textContent = error.message;
      document.querySelector("#student-dialog-error").hidden = false;
      notifyError("Gagal menambahkan siswa", error);
      return;
    }
    closeStudentDialog();
    await renderRombel();
    notifySuccess("Siswa ditambahkan", `${rows.length} siswa berhasil dimasukkan ke kelas.`);
  }

  async function renderGuruMapel() {
    const [teachers, subjects] = await Promise.all([loadTeachers(), loadSubjects()]);
    const [teacherCode, subjectCode] = await Promise.all([
      window.generateSequentialCode({
        table: tables.teachers,
        column: "kode_guru",
        prefix: codePrefixes.teacher,
        digits: 2,
        filters: { lembaga_id: state.activeInstitutionId },
      }),
      window.generateSequentialCode({
        table: tables.subjects,
        column: "kode_mapel",
        prefix: codePrefixes.subject,
        digits: 2,
        filters: { lembaga_id: state.activeInstitutionId },
      }),
    ]);
    operationContent.innerHTML = `
      <div class="formal-section-heading"><div><h2>Guru &amp; Mata Pelajaran</h2><p>Kelola data guru dan mata pelajaran lembaga.</p></div></div>
      <div class="formal-management-grid">
        <section class="formal-subcard"><h3>Data Guru</h3>
          <form id="teacher-form" class="formal-form">
            <input type="hidden" name="id">
            <label>Pilih data santri (opsional)<select id="teacher-source"><option value="">Ketik nama guru sendiri</option></select></label>
            <label>Kode guru<input name="kode_guru" value="${teacherCode}" readonly required></label><label>Nama guru<input name="nama_guru" required></label>
            <label>No. HP<input name="no_hp" type="tel"></label><label>Status<select name="status"><option>Aktif</option><option>Nonaktif</option></select></label>
            <label class="formal-checkbox-field"><input name="wajib_hadir_harian" type="checkbox"><span>Wajib Hadir Setiap Hari</span></label>
            <div class="formal-actions"><button class="button-primary" type="submit">Simpan guru</button><button class="button-secondary" type="reset">Batal</button></div>
          </form>
          <div class="table-scroll"><table><thead><tr><th>Kode</th><th>Nama</th><th>No. HP</th><th>Status</th><th>Wajib hadir</th><th>Aksi</th></tr></thead><tbody id="teacher-rows"></tbody></table></div>
        </section>
        <section class="formal-subcard"><h3>Data Mata Pelajaran</h3>
          <form id="subject-form" class="formal-form"><input type="hidden" name="id"><label>Kode mapel<input name="kode_mapel" value="${subjectCode}" readonly required></label><label>Nama mapel<input name="nama_mapel" required></label>
            <div class="formal-actions"><button class="button-primary" type="submit">Simpan mapel</button><button class="button-secondary" type="reset">Batal</button></div>
          </form>
          <div class="table-scroll"><table><thead><tr><th>Kode</th><th>Mata pelajaran</th><th>Aksi</th></tr></thead><tbody id="subject-rows"></tbody></table></div>
        </section>
      </div>`;
    const teacherRows = document.querySelector("#teacher-rows");
    const subjectRows = document.querySelector("#subject-rows");
    teacherRows.innerHTML = renderTableRows(teachers, [(row) => row.kode_guru, (row) => row.nama_guru, (row) => row.no_hp || "—", (row) => row.status || "Aktif", (row) => row.wajib_hadir_harian ? "Ya" : "Tidak"], (row) => tableActions("edit-teacher", "delete-teacher", row.id));
    subjectRows.innerHTML = renderTableRows(subjects, [(row) => row.kode_mapel, (row) => row.nama_mapel], (row) => tableActions("edit-subject", "delete-subject", row.id));
    const source = document.querySelector("#teacher-source");
    const { data: santri, error: santriError } = await supabase.from("santri").select("nama").order("nama");
    if (santriError) throw santriError;
    [...new Set((santri || []).map((item) => item.nama).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, "id"))
      .forEach((name) => source.add(new Option(name, name)));
    source.addEventListener("change", () => {
      if (source.value) document.querySelector("#teacher-form").elements.namedItem("nama_guru").value = source.value;
    });
    teacherRows.addEventListener("click", guardAsync("Gagal memproses data guru", (event) => handleMasterAction(event, teachers, "teacher", tables.teachers, "nama_guru")));
    subjectRows.addEventListener("click", guardAsync("Gagal memproses mata pelajaran", (event) => handleMasterAction(event, subjects, "subject", tables.subjects, "nama_mapel")));
    document.querySelector("#teacher-form").addEventListener("submit", (event) => saveInstitutionScopedForm(event, tables.teachers));
    document.querySelector("#subject-form").addEventListener("submit", (event) => saveInstitutionScopedForm(event, tables.subjects));
  }

  async function renderMasterHours() {
    const hours = await loadHours();
    operationContent.innerHTML = `
      <div class="formal-section-heading"><div><h2>Jam Pelajaran</h2><p>Atur slot waktu yang digunakan pada jadwal mingguan lembaga ini.</p></div></div>
      <form id="hour-form" class="formal-form formal-inline-form">
        <input type="hidden" name="id">
        <label>Urutan<input name="urutan" type="number" min="1" step="1" required></label>
        <label>Nama jam<input name="nama_jam" placeholder="Contoh: Jam ke-1" required></label>
        <label>Waktu<input name="waktu" placeholder="Contoh: 07:30 - 08:15" required></label>
        <div class="formal-actions"><button class="button-primary" type="submit">Simpan jam</button><button class="button-secondary" type="reset">Batal</button></div>
      </form>
      <div class="table-scroll"><table><thead><tr><th>Urutan</th><th>Nama jam</th><th>Waktu</th><th>Aksi</th></tr></thead><tbody id="hour-rows"></tbody></table></div>`;
    const tbody = document.querySelector("#hour-rows");
    tbody.innerHTML = renderTableRows(hours, [
      (row) => row.urutan,
      (row) => row.nama_jam,
      (row) => row.waktu,
    ], (row) => tableActions("edit-hour", "delete-hour", row.id));
    tbody.addEventListener("click", guardAsync("Gagal memproses jam pelajaran", (event) => handleMasterAction(event, hours, "hour", tables.hours, "nama_jam")));
    document.querySelector("#hour-form").addEventListener("submit", (event) => saveInstitutionScopedForm(event, tables.hours));
  }

  async function handleMasterAction(event, rows, type, table, titleKey) {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const row = rows.find((item) => String(item.id) === button.dataset.id);
    if (!row) return;
    if (button.dataset.action === `edit-${type}`) {
      const form = document.querySelector(`#${type}-form`);
      Object.entries(row).forEach(([key, value]) => {
        const field = form.elements.namedItem(key);
        if (field?.type === "checkbox") field.checked = Boolean(value);
        else if (field) field.value = value ?? "";
      });
      form.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (button.dataset.action === `delete-${type}`) {
      if (!window.confirm(`Hapus ${row[titleKey]}?`)) return;
      const { error } = await deleteInstitutionRows(table).eq("id", row.id);
      if (error) throw error;
      await renderActiveTab();
    }
  }

  async function saveInstitutionScopedForm(event, table, nullableFields = []) {
    event.preventDefault();
    const form = event.currentTarget;
    clearFormError(form);
    const values = formValues(form);
    const id = values.id;
    delete values.id;
    values.lembaga_id = state.activeInstitutionId;
    const dailyAttendanceField = form.elements.namedItem("wajib_hadir_harian");
    if (dailyAttendanceField) values.wajib_hadir_harian = dailyAttendanceField.checked;
    if (table === tables.classes && !id) values.tahun_ajaran = state.academicYear;
    nullableFields.forEach((field) => {
      if (!values[field]) values[field] = null;
    });
    try {
      if (table === tables.schedules) {
        const { data: hour, error: hourError } = await institutionQuery(tables.hours, "id, urutan")
          .eq("id", values.jam_id)
          .maybeSingle();
        if (hourError) throw hourError;
        if (!hour) throw new Error("Slot jam pelajaran yang dipilih tidak ditemukan.");
        values.jam_ke = hour.urutan;
      }
      const request = id
        ? updateInstitutionRows(table, values).eq("id", id)
        : supabase.from(table).insert(values);
      const { error } = await request;
      if (error) throw error;
      form.reset();
      await renderActiveTab();
      notifySuccess("Data tersimpan", "Perubahan berhasil disimpan.");
    } catch (error) {
      formError(form, error);
      notifyError("Gagal menyimpan data", error);
    }
  }

  function formatCalendarDateRange(startDate, endDate) {
    const format = (date, options) => new Intl.DateTimeFormat("id-ID", {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
      ...options,
    }).format(new Date(`${date}T00:00:00.000Z`));
    const sameYear = startDate.slice(0, 4) === endDate.slice(0, 4);
    const start = format(startDate, sameYear ? {} : { year: "numeric" });
    const end = format(endDate, { year: "numeric" });
    return `${start} – ${end}`;
  }

  async function saveCalendarDateRange(event, table) {
    event.preventDefault();
    const form = event.currentTarget;
    clearFormError(form);
    const values = formValues(form);
    const id = values.id;
    const startDate = String(values.tanggal || "");
    const dayCount = values.jumlah_hari === undefined || values.jumlah_hari === "" ? 1 : Number(values.jumlah_hari);

    try {
      if (!Number.isInteger(dayCount) || dayCount < 1 || dayCount > 60) {
        throw new Error("Jumlah hari harus berupa angka antara 1 dan 60.");
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
        throw new Error("Tanggal awal tidak valid.");
      }
      const currentDate = new Date(`${startDate}T00:00:00.000Z`);
      if (Number.isNaN(currentDate.getTime()) || currentDate.toISOString().slice(0, 10) !== startDate) {
        throw new Error("Tanggal awal tidak valid.");
      }
      const dates = [];
      for (let offset = 0; offset < dayCount; offset += 1) {
        if (offset > 0) currentDate.setUTCDate(currentDate.getUTCDate() + 1);
        const date = currentDate.toISOString().slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
          throw new Error("Rentang tanggal tidak boleh melewati tahun 9999.");
        }
        dates.push(date);
      }

      let existingRecord = null;
      if (id) {
        const { data, error } = await institutionQuery(table, "id, tanggal")
          .eq("id", id)
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error("Data kalender yang akan diedit tidak ditemukan pada lembaga ini.");
        existingRecord = data;
      }

      const rows = dates.map((tanggal) => ({
        lembaga_id: state.activeInstitutionId,
        tanggal,
        jenis: values.jenis,
        keterangan: values.keterangan,
      }));
      const { error } = await supabase.from(table)
        .upsert(rows, { onConflict: "lembaga_id,tanggal" });
      if (error) throw error;

      if (existingRecord && !dates.includes(existingRecord.tanggal)) {
        const { error: deleteError } = await deleteInstitutionRows(table).eq("id", id);
        if (deleteError) {
          throw new Error(`Rentang tanggal tersimpan, tetapi tanggal lama gagal dihapus: ${deleteError.message}`);
        }
      }

      form.reset();
      await renderActiveTab();
      notifySuccess("Kalender tersimpan", `${dayCount} hari (${formatCalendarDateRange(startDate, dates[dates.length - 1])}) berhasil disimpan.`);
    } catch (error) {
      formError(form, error);
      notifyError("Gagal menyimpan kalender", error);
    }
  }

  async function renderJadwal() {
    const [classes, teachers, subjects, hours, schedules] = await Promise.all([
      loadClasses(), loadTeachers(), loadSubjects(), loadHours(), loadRows(tables.schedules, "*", "hari"),
    ]);
    operationContent.innerHTML = `
      <div class="formal-section-heading"><div><h2>Jadwal Pelajaran</h2><p>Atur jadwal mingguan setiap rombongan belajar.</p></div></div>
      <form id="schedule-form" class="formal-form formal-inline-form">
        <input type="hidden" name="id">
        <label>Rombel<select name="rombel_id" required>${optionMarkup(classes, "id", (item) => item.nama_kelas, "Pilih rombel")}</select></label>
        <label>Hari<select name="hari" required>${optionMarkup(days.map((day) => ({ day })), "day", (item) => item.day, "Pilih hari")}</select></label>
        <label>Jam pelajaran<select name="jam_id" required>${optionMarkup(hours, "id", (item) => `${item.nama_jam} · ${item.waktu}`, "Pilih jam pelajaran")}</select></label>
        <label>Mata pelajaran<select name="mapel_id" required>${optionMarkup(subjects, "id", (item) => item.nama_mapel, "Pilih mapel")}</select></label>
        <label>Guru<select name="guru_id" required>${optionMarkup(teachers, "id", (item) => item.nama_guru, "Pilih guru")}</select></label>
        <div class="formal-actions"><button class="button-primary" type="submit">Simpan jadwal</button><button class="button-secondary" type="reset">Batal</button></div>
      </form>
      <div class="formal-toolbar"><label>Filter rombel<select id="schedule-class-filter">${optionMarkup(classes, "id", (item) => item.nama_kelas, "Semua rombel")}</select></label></div>
      <div class="table-scroll"><table><thead><tr><th>Rombel</th><th>Hari</th><th>Jam</th><th>Mata pelajaran</th><th>Guru</th><th>Aksi</th></tr></thead><tbody id="schedule-rows"></tbody></table></div>`;
    const rows = document.querySelector("#schedule-rows");
    const filter = document.querySelector("#schedule-class-filter");
    const display = () => {
      const selected = filter.value;
      const visible = (selected ? schedules.filter((item) => String(item.rombel_id) === selected) : [...schedules])
        .sort((a, b) => days.indexOf(a.hari) - days.indexOf(b.hari)
          || (hours.find((hour) => String(hour.id) === String(a.jam_id))?.urutan || 0)
            - (hours.find((hour) => String(hour.id) === String(b.jam_id))?.urutan || 0));
      rows.innerHTML = renderTableRows(visible, [
        (row) => classes.find((item) => String(item.id) === String(row.rombel_id))?.nama_kelas || "—",
        (row) => row.hari,
        (row) => {
          const hour = hours.find((item) => String(item.id) === String(row.jam_id));
          return hour ? `${hour.nama_jam} · ${hour.waktu}` : "Jam tidak ditemukan";
        },
        (row) => subjects.find((item) => String(item.id) === String(row.mapel_id))?.nama_mapel || "—",
        (row) => teachers.find((item) => String(item.id) === String(row.guru_id))?.nama_guru || "—",
      ], (row) => tableActions("edit-schedule", "delete-schedule", row.id));
    };
    display();
    filter.addEventListener("change", display);
    rows.addEventListener("click", guardAsync("Gagal memproses jadwal", async (event) => {
      const button = event.target.closest("[data-action]");
      const row = schedules.find((item) => String(item.id) === button?.dataset.id);
      if (!button || !row) return;
      if (button.dataset.action === "edit-schedule") {
        const form = document.querySelector("#schedule-form");
        Object.entries(row).forEach(([key, value]) => {
          if (form.elements.namedItem(key)) form.elements.namedItem(key).value = value ?? "";
        });
      } else if (button.dataset.action === "delete-schedule" && window.confirm("Hapus jadwal ini?")) {
        const { error } = await deleteInstitutionRows(tables.schedules).eq("id", row.id);
        if (error) throw error;
        await renderJadwal();
      }
    }));
    document.querySelector("#schedule-form").addEventListener("submit", (event) => saveInstitutionScopedForm(event, tables.schedules));
  }

  function showNoSchedule(container, message) {
    container.innerHTML = `<div class="formal-warning"><p>${escapeHtml(message)}</p><button class="button-primary" type="button" data-go-schedule>Isi Jadwal Pelajaran Sekarang</button></div>`;
    container.querySelector("[data-go-schedule]").addEventListener("click", () => showFormalView("jadwal"));
  }

  async function renderKalenderLibur() {
    const calendarDays = await loadRows(tables.calendarHolidays, "id, lembaga_id, tanggal, jenis, keterangan", "tanggal");
    operationContent.innerHTML = `
      <div class="formal-section-heading"><div><h2>Kalender Libur &amp; Ujian</h2><p>Atur tanggal non-KBM khusus untuk lembaga yang sedang aktif.</p></div></div>
      <form id="calendar-day-form" class="formal-form formal-inline-form">
        <input type="hidden" name="id">
        <label>Tanggal<input name="tanggal" type="date" required></label>
        <label>Jumlah Hari<input name="jumlah_hari" type="number" min="1" max="60" value="1"></label>
        <label>Jenis<select name="jenis" required><option value="">Pilih jenis</option><option value="Hari Libur">Hari Libur</option><option value="Hari Ujian">Hari Ujian</option></select></label>
        <label>Keterangan<input name="keterangan" placeholder="Contoh: Libur Maulid Nabi" required></label>
        <div class="formal-actions"><button class="button-primary" type="submit">Simpan tanggal</button><button class="button-secondary" type="reset">Batal</button></div>
      </form>
      <div class="table-scroll"><table><thead><tr><th>Tanggal</th><th>Jenis</th><th>Keterangan</th><th>Aksi</th></tr></thead><tbody id="calendar-day-rows"></tbody></table></div>`;
    const rows = document.querySelector("#calendar-day-rows");
    rows.innerHTML = renderTableRows(calendarDays, [
      (row) => row.tanggal,
      (row) => row.jenis,
      (row) => row.keterangan || "—",
    ], (row) => tableActions("edit-calendar-day", "delete-calendar-day", row.id));
    rows.addEventListener("click", guardAsync("Gagal memproses tanggal kalender", (event) => (
      handleMasterAction(event, calendarDays, "calendar-day", tables.calendarHolidays, "tanggal")
    )));
    document.querySelector("#calendar-day-form").addEventListener("submit", (event) => (
      saveCalendarDateRange(event, tables.calendarHolidays)
    ));
  }

  function scheduleStatusChoices(santriId, scheduleId, selected) {
    const name = `attendance-${santriId}-${scheduleId}`;
    return `<div class="formal-status-options">${statuses.map((status) => `<label><input type="radio" name="${escapeHtml(name)}" value="${escapeHtml(status)}" ${selected === status ? "checked" : ""} data-santri-id="${escapeHtml(santriId)}" data-jadwal-id="${escapeHtml(scheduleId)}"><span>${escapeHtml(status)}</span></label>`).join("")}</div>`;
  }

  async function renderAbsensiSiswa() {
    const classes = await loadClasses();
    operationContent.innerHTML = `
      <div class="formal-section-heading"><div><h2>Absensi Siswa</h2><p>Status dicatat untuk setiap jam pelajaran yang terjadwal pada tanggal tersebut.</p></div></div>
      <div class="formal-toolbar"><label>Tanggal<input id="student-attendance-date" type="date" value="${localDateValue()}"></label><label>Rombel<select id="student-attendance-class">${optionMarkup(classes, "id", (item) => item.nama_kelas, "Pilih rombel")}</select></label></div>
      <div id="student-attendance-list"><p class="muted">Pilih tanggal dan rombel untuk memuat jadwal.</p></div>`;
    const date = document.querySelector("#student-attendance-date");
    const classSelect = document.querySelector("#student-attendance-class");
    const list = document.querySelector("#student-attendance-list");
    let loadSequence = 0;
    const load = async () => {
      const requestSequence = ++loadSequence;
      const selectedDate = date.value;
      const selectedClass = classSelect.value;
      if (!selectedDate) {
        list.innerHTML = '<p class="muted">Pilih tanggal dan rombel untuk memuat jadwal.</p>';
        return;
      }
      list.innerHTML = '<p class="muted">Memuat absensi...</p>';
      const nonSchoolDay = await getNonSchoolDay(selectedDate);
      if (requestSequence !== loadSequence) return;
      if (nonSchoolDay) {
        renderNonSchoolDay(list, nonSchoolDay);
        return;
      }
      if (!selectedClass) {
        list.innerHTML = '<p class="muted">Pilih tanggal dan rombel untuk memuat jadwal.</p>';
        return;
      }
      const day = getDayName(selectedDate);
      const [{ data: schedules, error: scheduleError }, students, hours, subjects] = await Promise.all([
        institutionQuery(tables.schedules, "id, lembaga_id, rombel_id, hari, jam_id, mapel_id, guru_id")
          .eq("rombel_id", selectedClass).eq("hari", day),
        getClassStudents(selectedClass),
        loadHours(),
        loadSubjects(),
      ]);
      if (requestSequence !== loadSequence) return;
      if (scheduleError) throw scheduleError;
      if (!schedules?.length) {
        showNoSchedule(list, `Belum ada jadwal untuk kelas ini pada hari ${day}.`);
        return;
      }
      const orderedSchedules = schedules.sort((a, b) => (
        (hours.find((hour) => String(hour.id) === String(a.jam_id))?.urutan || 0)
        - (hours.find((hour) => String(hour.id) === String(b.jam_id))?.urutan || 0)
      ));
      const scheduleIds = orderedSchedules.map((item) => item.id);
      const { data: attendance, error: attendanceError } = await institutionQuery(tables.studentAttendance, "santri_id, jadwal_id, status")
        .eq("rombel_id", selectedClass).eq("tanggal", selectedDate).in("jadwal_id", scheduleIds);
      if (requestSequence !== loadSequence) return;
      if (attendanceError) throw attendanceError;
      const saved = new Map((attendance || []).map((item) => [`${item.santri_id}:${item.jadwal_id}`, item.status]));
      const scheduleHeaders = orderedSchedules.map((item) => {
        const hour = hours.find((entry) => String(entry.id) === String(item.jam_id));
        const subject = subjects.find((entry) => String(entry.id) === String(item.mapel_id));
        const hourNumber = hour?.urutan ?? hour?.nama_jam ?? "Jam";
        const label = `Jam ${hourNumber} (${subject?.nama_mapel || "Mapel tidak ditemukan"})`;
        return `<th title="${escapeHtml(hour?.waktu || "")}">${escapeHtml(label)}</th>`;
      }).join("");
      const rows = students.map((student) => `<tr><td>${escapeHtml(student.nama)}</td>${orderedSchedules.map((schedule) => {
        const key = `${student.santri_id}:${schedule.id}`;
        return `<td>${scheduleStatusChoices(student.santri_id, schedule.id, saved.get(key) || "Hadir")}</td>`;
      }).join("")}</tr>`).join("");
      list.innerHTML = `<form id="student-attendance-form"><div class="table-scroll"><table class="formal-attendance-matrix"><thead><tr><th>Nama siswa</th>${scheduleHeaders}</tr></thead><tbody>${rows || `<tr><td colspan="${orderedSchedules.length + 1}" class="formal-empty">Tidak ada siswa di kelas ini.</td></tr>`}</tbody></table></div><button class="button-primary" type="submit" ${students.length ? "" : "disabled"}>Simpan absensi per jam</button></form>`;
      list.querySelector("#student-attendance-form").addEventListener("submit", guardAsync("Gagal menyimpan absensi siswa", async (event) => {
        event.preventDefault();
        const rowsToSave = [...list.querySelectorAll("input[data-santri-id]:checked")].map((input) => ({
          lembaga_id: state.activeInstitutionId,
          rombel_id: selectedClass,
          santri_id: input.dataset.santriId,
          jadwal_id: input.dataset.jadwalId,
          tanggal: selectedDate,
          status: input.value,
          keterangan: "",
        }));
        const { error } = await supabase.from(tables.studentAttendance)
          .upsert(rowsToSave, { onConflict: "santri_id,tanggal,jadwal_id" });
        if (error) throw error;
        notifySuccess("Absensi tersimpan", `${rowsToSave.length} catatan absensi per jam berhasil disimpan.`);
      }));
    };
    classSelect.addEventListener("change", () => load().catch((error) => notifyError("Gagal memuat absensi siswa", error)));
    date.addEventListener("change", () => load().catch((error) => notifyError("Gagal memuat absensi siswa", error)));
  }

  async function renderAbsensiGuru(dateValue = localDateValue()) {
    operationContent.innerHTML = `
      <div class="formal-section-heading"><div><h2>Absensi Guru</h2><p>Daftar guru berdasarkan jadwal mengajar dan kewajiban hadir harian.</p></div></div>
      <div class="formal-toolbar"><label>Tanggal<input id="teacher-attendance-date" type="date" value="${escapeHtml(dateValue)}"></label></div>
      <div id="teacher-attendance-content"></div>`;
    const date = document.querySelector("#teacher-attendance-date");
    const content = document.querySelector("#teacher-attendance-content");
    let loadSequence = 0;
    const load = async () => {
      const requestSequence = ++loadSequence;
      const selectedDate = date.value;
      if (!selectedDate) {
        content.innerHTML = '<p class="muted">Pilih tanggal untuk memuat absensi.</p>';
        return;
      }
      content.innerHTML = '<p class="muted">Memuat absensi...</p>';
      const nonSchoolDay = await getNonSchoolDay(selectedDate);
      if (requestSequence !== loadSequence) return;
      if (nonSchoolDay) {
        renderNonSchoolDay(content, nonSchoolDay);
        return;
      }
      const day = getDayName(selectedDate);
      const [{ data: schedules, error: scheduleError }, teachers] = await Promise.all([
        institutionQuery(tables.schedules, "guru_id").eq("hari", day),
        loadTeachers(),
      ]);
      if (requestSequence !== loadSequence) return;
      if (scheduleError) throw scheduleError;
      const scheduledTeacherIds = new Set((schedules || []).map((row) => String(row.guru_id)));
      const teachersToAttend = teachers.filter((teacher) => (
        scheduledTeacherIds.has(String(teacher.id)) || teacher.wajib_hadir_harian
      ));
      if (!schedules?.length && !teachersToAttend.length) {
        showNoSchedule(content, `Belum ada jadwal hari ${day} dan tidak ada guru yang wajib hadir harian.`);
      } else {
        await renderTeacherAttendanceList(selectedDate, teachersToAttend, content, () => requestSequence === loadSequence);
      }
    };
    date.addEventListener("change", () => load().catch((error) => notifyError("Gagal memuat absensi guru", error)));
    await load();
  }

  async function renderTeacherAttendanceList(dateValue, teachers, container, isCurrent = () => true) {
    let saved = new Map();
    if (teachers.length) {
      const { data, error } = await institutionQuery(tables.teacherAttendance, "guru_id, status")
        .eq("tanggal", dateValue).in("guru_id", teachers.map((item) => item.id));
      if (!isCurrent()) return;
      if (error) throw error;
      saved = new Map((data || []).map((item) => [String(item.guru_id), item.status]));
    }
    container.innerHTML = `<form id="teacher-attendance-form"><div class="table-scroll"><table><thead><tr><th>Nama guru</th><th>Wajib hadir</th><th>Status kehadiran</th></tr></thead><tbody>${teachers.map((teacher) => `<tr><td>${escapeHtml(teacher.nama_guru)}</td><td>${teacher.wajib_hadir_harian ? "Ya" : "Tidak"}</td><td>${statusChoices(`absensi-guru-${teacher.id}`, saved.get(String(teacher.id)) || "Hadir", "data-guru-id", teacher.id)}</td></tr>`).join("") || '<tr><td colspan="3" class="formal-empty">Tidak ada guru yang perlu diabsen.</td></tr>'}</tbody></table></div><button class="button-primary" type="submit" ${teachers.length ? "" : "disabled"}>Simpan absensi guru</button></form>`;
    container.querySelector("#teacher-attendance-form").addEventListener("submit", guardAsync("Gagal menyimpan absensi guru", async (event) => {
      event.preventDefault();
      const rows = [...container.querySelectorAll("input[data-guru-id]:checked")].map((input) => ({
        lembaga_id: state.activeInstitutionId,
        guru_id: input.dataset.guruId,
        tanggal: dateValue,
        status: input.value,
        keterangan: "",
      }));
      const { error } = await supabase.from(tables.teacherAttendance).upsert(rows, { onConflict: "guru_id,tanggal" });
      if (error) throw error;
      notifySuccess("Absensi tersimpan", `${rows.length} data absensi guru berhasil disimpan.`);
    }));
  }

  async function renderPenilaian() {
    const [classes, subjects] = await Promise.all([loadClasses(), loadSubjects()]);
    operationContent.innerHTML = `
      <div class="formal-section-heading"><div><h2>Penilaian</h2><p>Nilai akhir dihitung dari rata-rata tugas, PTS, dan PAS. Predikat: A ≥ 85, B ≥ 75, C ≥ 60, selain itu D.</p></div></div>
      <div class="formal-toolbar"><label>Rombel<select id="grade-class">${optionMarkup(classes, "id", (item) => item.nama_kelas, "Pilih rombel")}</select></label><label>Mata pelajaran<select id="grade-subject">${optionMarkup(subjects, "id", (item) => item.nama_mapel, "Pilih mapel")}</select></label><label>Semester<select id="grade-semester"><option value="">Pilih semester</option><option>Ganjil</option><option>Genap</option></select></label></div>
      <form id="grade-form"><div id="grade-rows"><p class="muted">Pilih rombel, mata pelajaran, dan semester.</p></div></form>`;
    const classSelect = document.querySelector("#grade-class");
    const subjectSelect = document.querySelector("#grade-subject");
    const semesterSelect = document.querySelector("#grade-semester");
    const rowsContainer = document.querySelector("#grade-rows");
    const load = async () => {
      if (!classSelect.value || !subjectSelect.value || !semesterSelect.value) {
        rowsContainer.innerHTML = '<p class="muted">Pilih rombel, mata pelajaran, dan semester.</p>';
        return;
      }
      const students = await getClassStudents(classSelect.value);
      const { data: grades, error } = await institutionQuery(tables.grades, "santri_id, nilai_tugas, nilai_pts, nilai_pas")
        .eq("rombel_id", classSelect.value).eq("mapel_id", subjectSelect.value).eq("semester", semesterSelect.value);
      if (error) throw error;
      const gradeMap = new Map((grades || []).map((item) => [String(item.santri_id), item]));
      rowsContainer.innerHTML = `<div class="table-scroll"><table><thead><tr><th>Nama siswa</th><th>Nilai tugas</th><th>Nilai PTS</th><th>Nilai PAS</th><th>Nilai akhir</th><th>Predikat</th></tr></thead><tbody>${students.map((student) => {
        const grade = gradeMap.get(String(student.santri_id)) || {};
        return `<tr data-grade-student="${escapeHtml(student.santri_id)}"><td>${escapeHtml(student.nama)}</td><td><input data-score="nilai_tugas" type="number" min="0" max="100" step="0.01" value="${grade.nilai_tugas ?? 0}" required></td><td><input data-score="nilai_pts" type="number" min="0" max="100" step="0.01" value="${grade.nilai_pts ?? 0}" required></td><td><input data-score="nilai_pas" type="number" min="0" max="100" step="0.01" value="${grade.nilai_pas ?? 0}" required></td><td data-final>0</td><td data-predicate>D</td></tr>`;
      }).join("") || '<tr><td colspan="6" class="formal-empty">Tidak ada siswa di kelas ini.</td></tr>'}</tbody></table></div><button class="button-primary" type="submit" ${students.length ? "" : "disabled"}>Simpan nilai massal</button>`;
      rowsContainer.querySelectorAll("[data-grade-student]").forEach(updateGradeSummary);
    };
    [classSelect, subjectSelect, semesterSelect].forEach((select) => select.addEventListener("change", () => load().catch((error) => notifyError("Gagal memuat daftar nilai", error))));
    rowsContainer.addEventListener("input", (event) => {
      if (event.target.matches("[data-score]")) updateGradeSummary(event.target.closest("[data-grade-student]"));
    });
    document.querySelector("#grade-form").addEventListener("submit", guardAsync("Gagal menyimpan nilai", async (event) => {
      event.preventDefault();
      const rows = [...rowsContainer.querySelectorAll("[data-grade-student]")].map((row) => {
        const nilai_tugas = Number(row.querySelector('[data-score="nilai_tugas"]').value);
        const nilai_pts = Number(row.querySelector('[data-score="nilai_pts"]').value);
        const nilai_pas = Number(row.querySelector('[data-score="nilai_pas"]').value);
        const nilai_akhir = Math.round(((nilai_tugas + nilai_pts + nilai_pas) / 3) * 100) / 100;
        return {
          lembaga_id: state.activeInstitutionId,
          rombel_id: classSelect.value,
          santri_id: row.dataset.gradeStudent,
          mapel_id: subjectSelect.value,
          semester: semesterSelect.value,
          nilai_tugas,
          nilai_pts,
          nilai_pas,
          nilai_akhir,
          predikat: gradePredicate(nilai_akhir),
        };
      });
      const { error } = await supabase.from(tables.grades).upsert(rows, { onConflict: "santri_id,mapel_id,semester" });
      if (error) throw error;
      notifySuccess("Nilai tersimpan", `${rows.length} nilai berhasil disimpan.`);
    }));
  }

  function gradePredicate(score) {
    if (score >= 85) return "A";
    if (score >= 75) return "B";
    if (score >= 60) return "C";
    return "D";
  }

  function updateGradeSummary(row) {
    const scores = ["nilai_tugas", "nilai_pts", "nilai_pas"].map((key) => Number(row.querySelector(`[data-score="${key}"]`).value));
    const finalScore = Math.round((scores.reduce((total, score) => total + score, 0) / 3) * 100) / 100;
    row.querySelector("[data-final]").textContent = String(finalScore);
    row.querySelector("[data-predicate]").textContent = gradePredicate(finalScore);
  }

  async function renderActiveTab() {
    try {
      updateInstitutionName();
      if (state.activeView === "lembaga") {
        managementPanel.hidden = !canManage;
        operationsPanel.hidden = true;
        await renderManagementView();
        return;
      }
      managementPanel.hidden = true;
      operationsPanel.hidden = false;
      if (!state.activeInstitutionId) {
        operationContent.innerHTML = '<p class="muted">Pilih lembaga untuk menampilkan data akademik.</p>';
        return;
      }
      const renderers = {
        jam: renderMasterHours,
        rombel: renderRombel,
        guru: renderGuruMapel,
        jadwal: renderJadwal,
        "kalender-libur": renderKalenderLibur,
        "absensi-siswa": renderAbsensiSiswa,
        "absensi-guru": renderAbsensiGuru,
        nilai: renderPenilaian,
      };
      const render = renderers[state.activeView];
      if (!render) throw new Error("Menu diniyah tidak dikenali.");
      await render();
    } catch (error) {
      notifyError("Gagal memuat data sekolah diniyah", error);
      const errorMarkup = `<p class="formal-error">Data gagal dimuat: ${escapeHtml(error.message)}</p>`;
      if (state.activeView === "lembaga") managementPanel.insertAdjacentHTML("beforeend", errorMarkup);
      else operationContent.innerHTML = errorMarkup;
    }
  }

  document.querySelectorAll("[data-formal-view]").forEach((button) => {
    button.addEventListener("click", () => {
      showFormalView(button.dataset.formalView);
    });
  });

  formalRootToggle.addEventListener("click", () => {
    const expanded = formalRootToggle.getAttribute("aria-expanded") !== "true";
    formalRootToggle.setAttribute("aria-expanded", String(expanded));
    formalSidebar.hidden = !expanded;
  });
  document.querySelectorAll("[data-formal-group-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      state.expandedGroup = button.dataset.formalGroupToggle === state.expandedGroup
        ? ""
        : button.dataset.formalGroupToggle;
      updateFormalNavigation(false);
    });
  });

  institutionFilter.addEventListener("change", () => {
    if (isOperator) return;
    state.activeInstitutionId = institutionFilter.value;
    state.selectedClassId = "";
    renderActiveTab();
  });

  document.querySelector("#academic-year-form").addEventListener("submit", saveAcademicYear);
  document.querySelector("#institution-form").addEventListener("submit", saveInstitution);
  document.querySelector("#operator-form").addEventListener("submit", saveOperator);
  document.querySelector("#institution-rows").addEventListener("click", (event) => {
    const button = event.target.closest("[data-action='delete-institution']");
    if (button) handleManagementAction(button.dataset.action, button.dataset.id).catch((error) => notifyError("Gagal menghapus lembaga", error));
  });
  document.querySelector("#operator-rows").addEventListener("click", (event) => {
    const button = event.target.closest("[data-action='delete-operator']");
    if (button) handleManagementAction(button.dataset.action, button.dataset.id).catch((error) => notifyError("Gagal menghapus operator", error));
  });
  document.querySelector("#save-students").addEventListener("click", () => saveAddedStudents().catch((error) => notifyError("Gagal menambahkan siswa", error)));
  document.querySelectorAll("[data-close-dialog]").forEach((button) => button.addEventListener("click", closeStudentDialog));
  document.querySelectorAll("#academic-year-form, #institution-form, #operator-form").forEach((form) => form.addEventListener("reset", () => window.setTimeout(() => {
    clearFormError(form);
    if (form.id === "institution-form") {
      setNewInstitutionCode(form).catch((error) => {
        formError(form, error);
        notifyError("Gagal membuat kode lembaga otomatis", error);
      });
    }
  }, 0)));

  managementPanel.hidden = true;
  operationsPanel.hidden = false;
  updateFormalNavigation();
  if (isOperator && !session.diniyah_lembaga_id) {
    institutionName.textContent = "Akun operator belum terhubung ke lembaga";
    operationContent.innerHTML = '<p class="formal-error">Akun Anda belum memiliki diniyah_lembaga_id. Hubungi Admin Sekolah Diniyah Pusat.</p>';
    institutionFilter.disabled = true;
  } else {
    loadInstitutions().catch((error) => {
      notifyError("Gagal memuat lembaga diniyah", error);
      operationContent.innerHTML = `<p class="formal-error">Data lembaga gagal dimuat: ${escapeHtml(error.message)}</p>`;
    });
  }
})();
