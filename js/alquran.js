(() => {
  const supabase = window.portalSupabaseClient;
  const role = window.portalUserRole;
  const session = window.portalUserSession || {};
  const adminWorkspace = document.querySelector("#admin-workspace");
  const judgeWorkspace = document.querySelector("#judge-workspace");
  const loadError = document.querySelector("#alquran-load-error");
  const state = {
    majlis: [],
    members: [],
    students: [],
    examiners: [],
    exams: [],
    activeMajlisId: "",
    activeMove: null,
  };

  function showError(title, error) {
    console.error(title, error);
    window.showToast("error", title, error.message || "Terjadi kesalahan yang tidak diketahui.");
  }

  function showLoadError(error) {
    loadError.textContent = `Data Al-Qur'an gagal dimuat: ${error.message}`;
    loadError.hidden = false;
    showError("Gagal memuat data Al-Qur'an", error);
  }

  function setMessage(container, message) {
    container.replaceChildren();
    const item = document.createElement("p");
    item.className = "alquran-empty-message";
    item.textContent = message;
    container.append(item);
  }

  function getStudentId(student) {
    return student?.id;
  }

  function getStudentDisplayId(student) {
    return student?.id_santri || student?.nis || getStudentId(student) || "—";
  }

  function findStudent(studentId) {
    return state.students.find((student) => String(getStudentId(student)) === String(studentId));
  }

  function findMajlis(majlisId) {
    return state.majlis.find((item) => String(item.id) === String(majlisId));
  }

  function findExaminer(userId) {
    return state.examiners.find((user) => String(user.id) === String(userId));
  }

  function getMajlisMembers(majlisId) {
    return state.members.filter((member) => String(member.majlis_id) === String(majlisId));
  }

  function getName(studentId) {
    const student = findStudent(studentId);
    return student?.nama || `Santri ID ${studentId || "—"}`;
  }

  function getScore(value) {
    return value === null || value === undefined || value === "" ? "—" : String(value);
  }

  function getAverage(exam) {
    const values = [exam.nilai_kelancaran, exam.nilai_tajwid, exam.nilai_fashahah];
    if (values.some((value) => value === null || value === undefined || value === "")) return null;
    const scores = values.map(Number);
    if (scores.some((value) => !Number.isFinite(value))) return null;
    return Math.round((scores.reduce((sum, score) => sum + score, 0) / scores.length) * 100) / 100;
  }

  function displayAverage(exam) {
    const average = getAverage(exam);
    return average === null || average === undefined ? "—" : Number(average).toFixed(2);
  }

  function formatExamDate(value) {
    if (!value) return "—";
    const [year, month, day] = String(value).slice(0, 10).split("-");
    return year && month && day ? `${day}/${month}/${year}` : String(value);
  }

  function getLocalDateValue() {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  async function fetchMajlis() {
    const { data, error } = await supabase
      .from("alquran_majlis")
      .select("id, kode_majlis, nama_majlis, muallim_santri_id")
      .order("nama_majlis", { ascending: true });
    if (error) throw error;
    return data || [];
  }

  async function fetchMembers() {
    const { data, error } = await supabase
      .from("alquran_anggota")
      .select("id, majlis_id, santri_id");
    if (error) throw error;
    return data || [];
  }

  async function fetchStudents() {
    const { data, error } = await supabase
      .from("santri")
      .select("*")
      .order("nama", { ascending: true });
    if (error) throw error;
    return data || [];
  }

  async function fetchExaminers() {
    const { data, error } = await supabase
      .from("users")
      .select("id, santri_id, username, nama, role")
      .eq("role", "penguji_alquran")
      .order("nama", { ascending: true });
    if (error) throw error;
    return data || [];
  }

  async function fetchExams() {
    const { data, error } = await supabase
      .from("alquran_ujian")
      .select("id, santri_id, penguji_user_id, tanggal_ujian, materi_ujian, nilai_kelancaran, nilai_tajwid, nilai_fashahah, status_ujian, catatan_evaluasi");
    if (error) throw error;
    return data || [];
  }

  async function loadAdminData() {
    const [majlis, members, students, examiners, exams] = await Promise.all([
      fetchMajlis(),
      fetchMembers(),
      fetchStudents(),
      fetchExaminers(),
      fetchExams(),
    ]);
    state.majlis = majlis;
    state.members = members;
    state.students = students;
    state.examiners = examiners;
    state.exams = exams;
    renderAdmin();
  }

  async function refreshAdminAfterMutation(actionDescription) {
    try {
      await loadAdminData();
      return true;
    } catch (error) {
      showError(`${actionDescription}, tetapi daftar gagal diperbarui`, error);
      return false;
    }
  }

  async function loadJudgeData() {
    if (!session.id) throw new Error("ID akun penguji tidak ditemukan pada sesi login.");
    const { data: exams, error } = await supabase
      .from("alquran_ujian")
      .select("id, santri_id, penguji_user_id, tanggal_ujian, materi_ujian, nilai_kelancaran, nilai_tajwid, nilai_fashahah, status_ujian, catatan_evaluasi")
      .eq("penguji_user_id", session.id);
    if (error) throw error;
    state.exams = exams || [];
    const studentIds = [...new Set(state.exams.map((exam) => exam.santri_id).filter((id) => id !== null && id !== undefined))];
    if (!studentIds.length) {
      state.students = [];
      renderJudge();
      return;
    }

    const { data: students, error: studentsError } = await supabase
      .from("santri")
      .select("id, id_santri, nama")
      .in("id", studentIds);
    if (studentsError) throw studentsError;
    state.students = students || [];
    renderJudge();
  }

  async function refreshJudgeAfterMutation(actionDescription) {
    try {
      await loadJudgeData();
      return true;
    } catch (error) {
      showError(`${actionDescription}, tetapi daftar gagal diperbarui`, error);
      return false;
    }
  }

  function makeButton(label, action, className = "button-secondary") {
    const button = document.createElement("button");
    button.className = className;
    button.type = "button";
    button.dataset.action = action;
    button.textContent = label;
    return button;
  }

  function renderAdmin() {
    renderMajlis();
    renderExaminers();
    renderRekap();
    renderExaminerChoices();
  }

  function renderMajlis() {
    const body = document.querySelector("#majlis-table-body");
    const query = document.querySelector("#majlis-search").value.trim().toLocaleLowerCase("id");
    const items = state.majlis.filter((item) => [
      item.id,
      item.kode_majlis,
      item.nama_majlis,
      getName(item.muallim_santri_id),
      item.muallim_santri_id ? getStudentDisplayId(findStudent(item.muallim_santri_id) || {}) : "",
    ].some((value) => String(value ?? "").toLocaleLowerCase("id").includes(query)));

    body.replaceChildren();
    if (!items.length) {
      const row = body.insertRow();
      const cell = row.insertCell();
      cell.className = "alquran-empty";
      cell.colSpan = 5;
      cell.textContent = state.majlis.length ? "Pencarian tidak menemukan majlis." : "Belum ada majlis. Tambahkan majlis pertama untuk memulai.";
      return;
    }

    items.forEach((item) => {
      const row = body.insertRow();
      const idCell = row.insertCell();
      const idBadge = document.createElement("span");
      idBadge.className = "alquran-id-badge";
      idBadge.textContent = String(item.kode_majlis || item.id);
      idCell.append(idBadge);

      row.insertCell().textContent = item.nama_majlis || "—";
      row.insertCell().textContent = item.muallim_santri_id ? getName(item.muallim_santri_id) : "—";
      const count = row.insertCell();
      count.className = "alquran-count";
      count.textContent = String(getMajlisMembers(item.id).length);

      const actions = document.createElement("div");
      actions.className = "alquran-row-actions";
      const addButton = makeButton("＋ Anggota", "add-member");
      const muallimButton = makeButton("Pilih Muallim", "choose-muallim");
      const detailButton = makeButton("Detail", "detail");
      const editButton = makeButton("Edit", "edit");
      const deleteButton = makeButton("Hapus", "delete", "button-secondary alquran-delete-button");
      [addButton, muallimButton, detailButton, editButton, deleteButton].forEach((button) => {
        button.dataset.majlisId = String(item.id);
        actions.append(button);
      });
      row.insertCell().append(actions);
    });
  }

  function renderExaminers() {
    const body = document.querySelector("#penguji-table-body");
    body.replaceChildren();
    if (!state.examiners.length) {
      const row = body.insertRow();
      const cell = row.insertCell();
      cell.className = "alquran-empty";
      cell.colSpan = 4;
      cell.textContent = "Belum ada akun penguji aktif.";
      return;
    }

    state.examiners.forEach((user) => {
      const row = body.insertRow();
      const student = findStudent(user.santri_id);
      row.insertCell().textContent = student?.nama || user.nama || "—";
      row.insertCell().textContent = student ? String(getStudentDisplayId(student)) : String(user.santri_id || "—");
      row.insertCell().textContent = user.username || "—";
      const actions = document.createElement("div");
      actions.className = "alquran-row-actions";
      const reset = makeButton("Reset Password", "reset-password");
      const remove = makeButton("Hapus Akun", "delete-examiner", "button-secondary alquran-delete-button");
      [reset, remove].forEach((button) => {
        button.dataset.userId = String(user.id);
        actions.append(button);
      });
      row.insertCell().append(actions);
    });
  }

  function renderRekap() {
    const body = document.querySelector("#rekap-table-body");
    body.replaceChildren();
    if (!state.exams.length) {
      const row = body.insertRow();
      const cell = row.insertCell();
      cell.className = "alquran-empty";
      cell.colSpan = 11;
      cell.textContent = "Belum ada penugasan ujian.";
      return;
    }

    [...state.exams]
      .sort((left, right) => getName(left.santri_id).localeCompare(getName(right.santri_id), "id"))
      .forEach((exam) => {
        const row = body.insertRow();
        row.insertCell().textContent = getName(exam.santri_id);
        row.insertCell().textContent = formatExamDate(exam.tanggal_ujian);
        row.insertCell().textContent = exam.materi_ujian || "—";
        const examiner = findExaminer(exam.penguji_user_id);
        row.insertCell().textContent = examiner?.nama || examiner?.username || "—";
        row.insertCell().textContent = getScore(exam.nilai_kelancaran);
        row.insertCell().textContent = getScore(exam.nilai_tajwid);
        row.insertCell().textContent = getScore(exam.nilai_fashahah);
        row.insertCell().textContent = displayAverage(exam);
        const status = row.insertCell();
        status.append(makeStatusBadge(exam.status_ujian));
        row.insertCell().textContent = exam.catatan_evaluasi || "—";
        const actions = document.createElement("div");
        actions.className = "alquran-row-actions alquran-rekap-actions";
        const mutateButton = makeButton("Mutasi Majlis", "mutate-majlis");
        mutateButton.dataset.santriId = String(exam.santri_id);
        const deleteButton = makeButton("Hapus", "delete-exam", "button-secondary alquran-delete-button");
        deleteButton.dataset.examId = String(exam.id);
        actions.append(mutateButton, deleteButton);
        row.insertCell().append(actions);
      });
  }

  function makeStatusBadge(status) {
    const badge = document.createElement("span");
    const normalized = status || "Belum Diuji";
    badge.className = `alquran-status ${normalized === "Lulus" ? "status-pass" : normalized === "Mengulang" ? "status-retry" : "status-pending"}`;
    badge.textContent = normalized;
    return badge;
  }

  function renderJudge() {
    const body = document.querySelector("#judge-table-body");
    body.replaceChildren();
    if (!state.exams.length) {
      const row = body.insertRow();
      const cell = row.insertCell();
      cell.className = "alquran-empty";
      cell.colSpan = 10;
      cell.textContent = "Belum ada santri yang ditugaskan kepada Anda.";
      return;
    }

    state.exams.forEach((exam) => {
      const row = body.insertRow();
      row.dataset.examId = String(exam.id);
      row.insertCell().textContent = getName(exam.santri_id);
      row.insertCell().textContent = formatExamDate(exam.tanggal_ujian);
      row.insertCell().textContent = exam.materi_ujian || "—";
      row.insertCell().textContent = getScore(exam.nilai_kelancaran);
      row.insertCell().textContent = getScore(exam.nilai_tajwid);
      row.insertCell().textContent = getScore(exam.nilai_fashahah);
      row.insertCell().textContent = displayAverage(exam);
      const status = row.insertCell();
      status.append(makeStatusBadge(exam.status_ujian));
      row.insertCell().textContent = exam.catatan_evaluasi || "—";
      const action = makeButton("Input / Edit Nilai", "edit-score", "button-primary alquran-score-button");
      action.dataset.examId = String(exam.id);
      row.insertCell().append(action);
    });
  }

  async function openMajlisForm(item = null) {
    const form = document.querySelector("#majlis-form");
    form.reset();
    document.querySelector("#majlis-id").value = item?.id || "";
    const codeInput = document.querySelector("#majlis-code");
    codeInput.readOnly = true;
    codeInput.value = item?.kode_majlis || "";
    document.querySelector("#majlis-name").value = item?.nama_majlis || "";
    document.querySelector("#majlis-dialog-title").textContent = item ? "Edit Majlis" : "Tambah Majlis";
    const errorElement = document.querySelector("#majlis-error");
    errorElement.hidden = true;
    if (!item) {
      try {
        codeInput.value = await window.generateSequentialCode({
          table: "alquran_majlis",
          column: "kode_majlis",
          prefix: "MJ-",
          digits: 2,
        });
      } catch (error) {
        errorElement.textContent = `Gagal membuat kode majlis: ${error.message}`;
        errorElement.hidden = false;
        showError("Gagal membuat kode majlis otomatis", error);
        return;
      }
    }
    document.querySelector("#majlis-dialog").showModal();
  }

  async function saveMajlis(event) {
    event.preventDefault();
    const input = document.querySelector("#majlis-name");
    const code = document.querySelector("#majlis-code").value.trim();
    const id = document.querySelector("#majlis-id").value;
    const errorElement = document.querySelector("#majlis-error");
    const button = event.currentTarget.querySelector('button[type="submit"]');
    const name = input.value.trim();
    if (!name || !code) return;
    button.disabled = true;
    errorElement.hidden = true;
    try {
      const query = id
        ? supabase.from("alquran_majlis").update({ kode_majlis: code, nama_majlis: name }).eq("id", id)
        : supabase.from("alquran_majlis").insert({ kode_majlis: code, nama_majlis: name });
      const { data, error } = await query.select("id, kode_majlis, nama_majlis, muallim_santri_id").single();
      if (error) throw error;
      if (!data) throw new Error("Majlis tidak berhasil disimpan.");
      document.querySelector("#majlis-dialog").close();
      if (!await refreshAdminAfterMutation("Majlis berhasil disimpan")) return;
      window.showToast("success", "Majlis Tersimpan", `${name} berhasil disimpan.`);
    } catch (error) {
      errorElement.textContent = `Gagal menyimpan majlis: ${error.message}`;
      errorElement.hidden = false;
      showError("Gagal menyimpan majlis", error);
    } finally {
      button.disabled = false;
    }
  }

  async function deleteMajlis(item) {
    if (!item) return;
    if (!window.confirm(`Hapus majlis "${item.nama_majlis}" beserta seluruh anggotanya?`)) return;
    let membersRemoved = false;
    try {
      const { error: memberError } = await supabase
        .from("alquran_anggota")
        .delete()
        .eq("majlis_id", item.id);
      if (memberError) throw memberError;
      membersRemoved = true;
      const { data, error } = await supabase
        .from("alquran_majlis")
        .delete()
        .eq("id", item.id)
        .select("id")
        .single();
      if (error) throw error;
      if (!data) throw new Error("Majlis tidak ditemukan atau akses ditolak.");
      if (!await refreshAdminAfterMutation("Majlis berhasil dihapus")) return;
      window.showToast("success", "Majlis Dihapus", `${item.nama_majlis} berhasil dihapus.`);
    } catch (error) {
      showError(membersRemoved ? "Gagal menghapus majlis setelah anggotanya dikosongkan" : "Gagal menghapus majlis", error);
    }
  }

  function openPicker(mode, majlisId = "") {
    state.activeMajlisId = String(majlisId || "");
    const dialog = document.querySelector("#member-picker-dialog");
    const search = document.querySelector("#member-picker-search");
    search.value = "";
    const title = document.querySelector("#member-picker-title");
    const note = document.querySelector("#member-picker-note");
    const eyebrow = document.querySelector("#member-picker-eyebrow");
    title.textContent = mode === "muallim" ? "Pilih Muallim" : "Tambah Anggota";
    note.textContent = findMajlis(majlisId)?.nama_majlis || "";
    eyebrow.textContent = mode === "muallim" ? "PILIH MUALLIM" : "DATA SANTRI";
    dialog.dataset.mode = mode;
    renderPicker();
    dialog.showModal();
  }

  function renderPicker() {
    const dialog = document.querySelector("#member-picker-dialog");
    const mode = dialog.dataset.mode;
    const query = document.querySelector("#member-picker-search").value.trim().toLocaleLowerCase("id");
    const assigned = new Set([
      ...state.members.map((member) => String(member.santri_id)),
      ...state.majlis
        .map((item) => item.muallim_santri_id)
        .filter((studentId) => studentId !== null && studentId !== undefined)
        .map(String),
    ]);
    const candidates = state.students.filter((student) => {
      const id = String(getStudentId(student));
      const values = [student.nama, getStudentDisplayId(student), id];
      const matches = values.some((value) => String(value ?? "").toLocaleLowerCase("id").includes(query));
      return matches && (mode === "muallim" || !assigned.has(id));
    });
    const results = document.querySelector("#member-picker-results");
    results.replaceChildren();
    if (!candidates.length) {
      setMessage(results, mode === "muallim"
        ? "Tidak ada santri yang cocok dengan pencarian."
        : "Semua santri sudah terdaftar di majlis atau tidak ada yang cocok.");
      return;
    }
    candidates.forEach((student) => {
      const option = document.createElement("button");
      option.className = "alquran-picker-option";
      option.type = "button";
      option.dataset.action = mode === "muallim" ? "set-muallim" : "add-member";
      option.dataset.santriId = String(getStudentId(student));
      option.dataset.majlisId = state.activeMajlisId;
      const name = document.createElement("strong");
      name.textContent = student.nama || "Tanpa nama";
      const id = document.createElement("small");
      id.textContent = `ID ${getStudentDisplayId(student)}`;
      option.append(name, id);
      results.append(option);
    });
  }

  async function addMember(studentId, majlisId, button) {
    const student = findStudent(studentId);
    const majlis = findMajlis(majlisId);
    if (!student || !majlis || button.disabled) return;
    button.disabled = true;
    try {
      const { data, error } = await supabase
        .from("alquran_anggota")
        .insert({ majlis_id: majlis.id, santri_id: getStudentId(student) })
        .select("id, majlis_id, santri_id")
        .single();
      if (error) throw error;
      if (!data) throw new Error("Anggota tidak berhasil ditambahkan.");
      document.querySelector("#member-picker-dialog").close();
      if (!await refreshAdminAfterMutation("Anggota berhasil ditambahkan")) return;
      window.showToast("success", "Anggota Ditambahkan", `${student.nama} ditambahkan ke ${majlis.nama_majlis}.`);
    } catch (error) {
      button.disabled = false;
      showError("Gagal menambahkan anggota majlis", error);
    }
  }

  async function setMuallim(studentId, majlisId, button) {
    const student = findStudent(studentId);
    const majlis = findMajlis(majlisId);
    if (!student || !majlis || button.disabled) return;
    button.disabled = true;
    try {
      const { data, error } = await supabase
        .from("alquran_majlis")
        .update({ muallim_santri_id: getStudentId(student) })
        .eq("id", majlis.id)
        .select("id")
        .single();
      if (error) throw error;
      if (!data) throw new Error("Muallim tidak berhasil diperbarui.");
      document.querySelector("#member-picker-dialog").close();
      if (!await refreshAdminAfterMutation("Muallim berhasil diperbarui")) return;
      window.showToast("success", "Muallim Diperbarui", `${student.nama} ditetapkan untuk ${majlis.nama_majlis}.`);
    } catch (error) {
      button.disabled = false;
      showError("Gagal memilih muallim", error);
    }
  }

  function renderMajlisDetails(majlisId) {
    const majlis = findMajlis(majlisId);
    const summary = document.querySelector("#majlis-detail-summary");
    const memberList = document.querySelector("#majlis-detail-members");
    summary.replaceChildren();
    memberList.replaceChildren();
    if (!majlis) {
      setMessage(memberList, "Majlis tidak ditemukan.");
      return;
    }
    document.querySelector("#majlis-detail-title").textContent = majlis.nama_majlis || "Detail Majlis";
    [
      ["ID Majlis", majlis.id],
      ["Nama Majlis", majlis.nama_majlis],
      ["Muallim", majlis.muallim_santri_id ? getName(majlis.muallim_santri_id) : "—"],
    ].forEach(([labelText, valueText]) => {
      const item = document.createElement("div");
      item.className = "alquran-detail-item";
      const label = document.createElement("dt");
      label.textContent = labelText;
      const value = document.createElement("dd");
      value.textContent = String(valueText || "—");
      item.append(label, value);
      summary.append(item);
    });

    const members = getMajlisMembers(majlis.id);
    document.querySelector("#majlis-member-count").textContent = `${members.length} santri`;
    if (!members.length) {
      setMessage(memberList, "Belum ada anggota di majlis ini.");
      return;
    }
    members.forEach((member) => {
      const row = document.createElement("div");
      row.className = "alquran-detail-member";
      const copy = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = getName(member.santri_id);
      const id = document.createElement("small");
      id.textContent = `ID ${getStudentDisplayId(findStudent(member.santri_id) || { id: member.santri_id })}`;
      copy.append(name, id);
      const remove = makeButton("Keluarkan", "remove-member", "button-secondary alquran-eject-button");
      remove.dataset.memberId = String(member.id);
      remove.dataset.majlisId = String(majlis.id);
      row.append(copy, remove);
      memberList.append(row);
    });
  }

  async function openMajlisDetails(majlisId) {
    document.querySelector("#majlis-detail-dialog").showModal();
    try {
      await loadAdminData();
      renderMajlisDetails(majlisId);
    } catch (error) {
      showError("Gagal memuat detail majlis", error);
      setMessage(document.querySelector("#majlis-detail-members"), `Detail gagal dimuat: ${error.message}`);
    }
  }

  async function removeMember(memberId, button) {
    if (!window.confirm("Keluarkan santri ini dari majlis?")) return;
    button.disabled = true;
    try {
      const { data, error } = await supabase
        .from("alquran_anggota")
        .delete()
        .eq("id", memberId)
        .select("id")
        .single();
      if (error) throw error;
      if (!data) throw new Error("Anggota tidak ditemukan atau akses ditolak.");
      if (!await refreshAdminAfterMutation("Anggota berhasil dikeluarkan")) return;
      renderMajlisDetails(button.dataset.majlisId);
      window.showToast("success", "Anggota Dikeluarkan", "Santri berhasil dikeluarkan dari majlis.");
    } catch (error) {
      button.disabled = false;
      showError("Gagal mengeluarkan anggota majlis", error);
    }
  }

  function openMutasiDialog() {
    const search = document.querySelector("#mutasi-search");
    search.value = "";
    search.closest(".table-live-search").hidden = false;
    document.querySelector("#mutasi-results").hidden = false;
    state.activeMove = null;
    document.querySelector("#mutasi-selection").hidden = true;
    document.querySelector("#mutasi-error").hidden = true;
    renderMutationResults();
    document.querySelector("#mutasi-dialog").showModal();
  }

  function openMutationForStudent(studentId) {
    const memberships = state.members.filter((member) => String(member.santri_id) === String(studentId));
    if (!memberships.length) {
      window.showToast("warning", "Santri Belum Terdaftar", "Santri ini belum menjadi anggota majlis, sehingga tidak dapat dimutasi.");
      return;
    }
    if (memberships.length > 1) {
      showError("Data Anggota Majlis Ganda", new Error("Santri ini tercatat pada lebih dari satu majlis. Periksa data alquran_anggota terlebih dahulu."));
      return;
    }
    openMutasiDialog();
    document.querySelector("#mutasi-search").closest(".table-live-search").hidden = true;
    document.querySelector("#mutasi-results").hidden = true;
    selectMove(memberships[0].id, null);
  }

  function renderMutationResults() {
    const query = document.querySelector("#mutasi-search").value.trim().toLocaleLowerCase("id");
    const results = document.querySelector("#mutasi-results");
    const matches = state.members
      .map((member) => ({ member, majlis: findMajlis(member.majlis_id), student: findStudent(member.santri_id) }))
      .filter(({ majlis, student }) => majlis && student)
      .filter(({ majlis, student }) => [
        student.nama,
        getStudentDisplayId(student),
        student.id,
        majlis.nama_majlis,
        majlis.id,
      ].some((value) => String(value ?? "").toLocaleLowerCase("id").includes(query)));
    results.replaceChildren();
    if (!matches.length) {
      setMessage(results, "Tidak ada anggota majlis yang cocok dengan pencarian.");
      return;
    }
    matches.forEach(({ member, majlis, student }) => {
      const option = document.createElement("button");
      option.className = "alquran-picker-option";
      option.type = "button";
      option.dataset.action = "select-move";
      option.dataset.memberId = String(member.id);
      const name = document.createElement("strong");
      name.textContent = student.nama || "Tanpa nama";
      const detail = document.createElement("small");
      detail.textContent = `ID ${getStudentDisplayId(student)} · ${majlis.nama_majlis}`;
      option.append(name, detail);
      results.append(option);
    });
  }

  function selectMove(memberId, button) {
    const member = state.members.find((item) => String(item.id) === String(memberId));
    const majlis = member ? findMajlis(member.majlis_id) : null;
    const student = member ? findStudent(member.santri_id) : null;
    if (!member || !majlis || !student) return;
    state.activeMove = member;
    document.querySelector("#mutasi-student-summary").textContent = `${student.nama} (ID ${getStudentDisplayId(student)}) · Asal: ${majlis.nama_majlis}`;
    const destination = document.querySelector("#mutasi-destination");
    destination.replaceChildren();
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Pilih majlis tujuan";
    destination.append(placeholder);
    state.majlis.filter((item) => String(item.id) !== String(majlis.id)).forEach((item) => {
      const option = document.createElement("option");
      option.value = String(item.id);
      option.textContent = item.nama_majlis;
      destination.append(option);
    });
    document.querySelector("#mutasi-selection").hidden = false;
    document.querySelector("#move-member-button").disabled = true;
    document.querySelector("#mutasi-error").hidden = state.majlis.length > 1;
    if (state.majlis.length <= 1) {
      document.querySelector("#mutasi-error").textContent = "Tambahkan majlis tujuan sebelum memindahkan santri.";
    }
    button?.setAttribute("aria-pressed", "true");
  }

  async function moveMember() {
    const member = state.activeMove;
    const destinationId = document.querySelector("#mutasi-destination").value;
    const errorElement = document.querySelector("#mutasi-error");
    if (!member || !destinationId) {
      errorElement.textContent = "Pilih santri dan majlis tujuan terlebih dahulu.";
      errorElement.hidden = false;
      return;
    }
    const button = document.querySelector("#move-member-button");
    button.disabled = true;
    errorElement.hidden = true;
    try {
      const { data, error } = await supabase
        .from("alquran_anggota")
        .update({ majlis_id: destinationId })
        .eq("id", member.id)
        .select("id")
        .single();
      if (error) throw error;
      if (!data) throw new Error("Mutasi anggota tidak berhasil.");
      document.querySelector("#mutasi-dialog").close();
      if (!await refreshAdminAfterMutation("Mutasi berhasil disimpan")) return;
      window.showToast("success", "Mutasi Majlis Berhasil", `${getName(member.santri_id)} berhasil dipindahkan.`);
    } catch (error) {
      button.disabled = false;
      showError("Gagal memutasi anggota majlis", error);
    }
  }

  function renderExaminerChoices() {
    const availableMuallims = [...new Map(
      state.majlis
        .filter((item) => item.muallim_santri_id !== null && item.muallim_santri_id !== undefined)
        .map((item) => [String(item.muallim_santri_id), findStudent(item.muallim_santri_id)])
        .filter(([, student]) => student),
    ).values()].filter((student) => !state.examiners.some(
      (user) => String(user.santri_id) === String(getStudentId(student)),
    ));

    const select = document.querySelector("#penguji-santri");
    select.replaceChildren();
    appendPlaceholder(select, "Pilih muallim");
    availableMuallims.forEach((student) => {
      appendOption(select, getStudentId(student), `${student.nama} · ID ${getStudentDisplayId(student)}`);
    });
    document.querySelector("#add-penguji-button").disabled = !availableMuallims.length;
    document.querySelector("#add-penguji-button").title = availableMuallims.length
      ? ""
      : "Belum ada muallim tanpa akun penguji.";
  }

  function appendPlaceholder(select, label) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = label;
    select.append(option);
  }

  function appendOption(select, value, label) {
    const option = document.createElement("option");
    option.value = String(value);
    option.textContent = label;
    select.append(option);
  }

  function openExaminerForm() {
    renderExaminerChoices();
    const form = document.querySelector("#penguji-form");
    form.reset();
    document.querySelector("#penguji-error").hidden = true;
    document.querySelector("#penguji-dialog").showModal();
  }

  async function createExaminer(event) {
    event.preventDefault();
    const student = findStudent(document.querySelector("#penguji-santri").value);
    const username = document.querySelector("#penguji-username").value.trim();
    const password = document.querySelector("#penguji-password").value;
    const errorElement = document.querySelector("#penguji-error");
    const button = event.currentTarget.querySelector('button[type="submit"]');
    if (!student || !username) return;
    if (password.length < 8) {
      errorElement.textContent = "Password akun penguji wajib minimal 8 karakter.";
      errorElement.hidden = false;
      return;
    }
    button.disabled = true;
    errorElement.hidden = true;
    try {
      const { data, error } = await supabase
        .from("users")
        .insert({
          santri_id: getStudentId(student),
          nama: student.nama,
          username,
          password,
          role: "penguji_alquran",
        })
        .select("id, santri_id, username, nama, role")
        .single();
      if (error) throw error;
      if (!data) throw new Error("Akun penguji tidak berhasil dibuat.");
      document.querySelector("#penguji-dialog").close();
      if (!await refreshAdminAfterMutation("Akun penguji berhasil dibuat")) return;
      window.showToast("success", "Akun Penguji Dibuat", `Akun untuk ${student.nama} berhasil dibuat.`);
    } catch (error) {
      errorElement.textContent = `Gagal membuat akun: ${error.message}`;
      errorElement.hidden = false;
      showError("Gagal membuat akun penguji", error);
    } finally {
      button.disabled = false;
    }
  }

  async function resetExaminerPassword(userId, button) {
    if (!window.confirm("Atur password baru untuk akun penguji ini?")) return;
    const password = window.prompt("Masukkan password baru (minimal 8 karakter):");
    if (password === null) return;
    if (password.length < 8) {
      window.showToast("warning", "Password terlalu pendek", "Gunakan minimal 8 karakter.");
      return;
    }
    const confirmation = window.prompt("Ulangi password baru:");
    if (confirmation === null) return;
    if (password !== confirmation) {
      window.showToast("error", "Password tidak cocok", "Kedua password harus sama.");
      return;
    }
    button.disabled = true;
    try {
      const { data, error } = await supabase
        .from("users")
        .update({ password })
        .eq("id", userId)
        .eq("role", "penguji_alquran")
        .select("id")
        .single();
      if (error) throw error;
      if (!data) throw new Error("Akun tidak ditemukan atau akses ditolak.");
      window.showToast("success", "Password Diperbarui", "Password akun penguji berhasil diperbarui.");
    } catch (error) {
      showError("Gagal mereset password penguji", error);
    } finally {
      button.disabled = false;
    }
  }

  async function deleteExaminer(userId, button) {
    const assignedExams = state.exams.filter((exam) => String(exam.penguji_user_id) === String(userId));
    if (assignedExams.length) {
      window.showToast("warning", "Akun Masih Ditugaskan", "Akun tidak dapat dihapus selama masih memiliki penugasan ujian.");
      return;
    }
    const user = findExaminer(userId);
    if (!user || !window.confirm(`Hapus akun penguji "${user.nama || user.username}"?`)) return;
    button.disabled = true;
    try {
      const { data, error } = await supabase
        .from("users")
        .delete()
        .eq("id", user.id)
        .eq("role", "penguji_alquran")
        .select("id")
        .single();
      if (error) throw error;
      if (!data) throw new Error("Akun tidak ditemukan atau akses ditolak.");
      if (!await refreshAdminAfterMutation("Akun penguji berhasil dihapus")) return;
      window.showToast("success", "Akun Penguji Dihapus", "Akun penguji berhasil dihapus.");
    } catch (error) {
      button.disabled = false;
      showError("Gagal menghapus akun penguji", error);
    }
  }

  function openAssignmentForm() {
    const majlisSelect = document.querySelector("#assignment-majlis");
    const examinerSelect = document.querySelector("#assignment-penguji");
    majlisSelect.replaceChildren();
    examinerSelect.replaceChildren();
    appendPlaceholder(majlisSelect, "Pilih majlis");
    appendPlaceholder(examinerSelect, "Pilih penguji");
    state.majlis.forEach((item) => appendOption(majlisSelect, item.id, item.nama_majlis));
    state.examiners.forEach((user) => appendOption(examinerSelect, user.id, user.nama || user.username));
    document.querySelector("#assignment-form").reset();
    document.querySelector("#assignment-date").value = getLocalDateValue();
    resetAssignmentMaterials();
    document.querySelector("#assignment-error").hidden = true;
    updateAssignmentMemberCount();
    document.querySelector("#assignment-dialog").showModal();
  }

  function makeAssignmentMaterialRow(index) {
    const row = document.createElement("div");
    row.className = "assignment-material-row";
    const label = document.createElement("label");
    label.className = "dialog-field";
    const inputId = `assignment-materi-${index}`;
    label.htmlFor = inputId;
    const labelText = document.createElement("span");
    labelText.textContent = `Materi Ujian ${index}`;
    const input = document.createElement("input");
    input.id = inputId;
    input.dataset.assignmentMaterial = "";
    input.maxLength = 160;
    input.placeholder = "Contoh: Hafalan Juz 1";
    label.append(labelText, input);
    row.append(label);
    return row;
  }

  function renumberAssignmentMaterials() {
    const rows = [...document.querySelectorAll("#assignment-material-list .assignment-material-row")];
    rows.forEach((row, index) => {
      const input = row.querySelector("[data-assignment-material]");
      const label = row.querySelector("label");
      const inputId = `assignment-materi-${index + 1}`;
      input.id = inputId;
      label.htmlFor = inputId;
      label.querySelector("span").textContent = `Materi Ujian ${index + 1}`;

      let removeButton = row.querySelector("[data-action='remove-assignment-material']");
      if (index === 0) {
        removeButton?.remove();
      } else if (!removeButton) {
        removeButton = makeButton("×", "remove-assignment-material", "button-secondary alquran-remove-material");
        removeButton.setAttribute("aria-label", `Hapus Materi Ujian ${index + 1}`);
        row.append(removeButton);
      } else {
        removeButton.setAttribute("aria-label", `Hapus Materi Ujian ${index + 1}`);
      }
    });
  }

  function resetAssignmentMaterials() {
    const list = document.querySelector("#assignment-material-list");
    list.replaceChildren(makeAssignmentMaterialRow(1));
  }

  function addAssignmentMaterial() {
    const list = document.querySelector("#assignment-material-list");
    const count = list.querySelectorAll(".assignment-material-row").length;
    list.append(makeAssignmentMaterialRow(count + 1));
    renumberAssignmentMaterials();
    list.lastElementChild.querySelector("input").focus();
  }

  function removeAssignmentMaterial(button) {
    button.closest(".assignment-material-row")?.remove();
    renumberAssignmentMaterials();
  }

  function updateAssignmentMemberCount() {
    const majlisId = document.querySelector("#assignment-majlis").value;
    const count = majlisId ? getMajlisMembers(majlisId).length : 0;
    document.querySelector("#assignment-member-count").textContent = majlisId
      ? `${count} anggota santri akan ditugaskan.`
      : "Pilih majlis untuk melihat jumlah santri yang akan ditugaskan.";
  }

  async function createAssignment(event) {
    event.preventDefault();
    const majlisId = document.querySelector("#assignment-majlis").value;
    const examinerId = document.querySelector("#assignment-penguji").value;
    const examDate = document.querySelector("#assignment-date").value;
    const majlis = findMajlis(majlisId);
    const examiner = findExaminer(examinerId);
    const materials = [...document.querySelectorAll("[data-assignment-material]")]
      .map((input) => input.value.trim())
      .filter(Boolean);
    const errorElement = document.querySelector("#assignment-error");
    const button = event.currentTarget.querySelector('button[type="submit"]');
    const studentIds = [...new Set(
      getMajlisMembers(majlisId).map((member) => String(member.santri_id)),
    )];
    if (!majlis || !examinerId || !examiner || !examDate || !studentIds.length || !materials.length) {
      errorElement.textContent = !studentIds.length
        ? "Majlis belum memiliki anggota santri."
        : "Pilih majlis, penguji, tanggal, dan isi minimal satu materi ujian.";
      errorElement.hidden = false;
      return;
    }

    const material = materials.join(" | ");
    const existingAssignments = new Set(state.exams
      .filter((exam) => (
        String(exam.penguji_user_id) === String(examinerId)
        && exam.tanggal_ujian === examDate
        && exam.materi_ujian === material
      ))
      .map((exam) => String(exam.santri_id)));
    const assignments = studentIds
      .filter((studentId) => !existingAssignments.has(studentId))
      .map((studentId) => ({
        santri_id: studentId,
        penguji_user_id: examinerId,
        tanggal_ujian: examDate,
        materi_ujian: material,
        status_ujian: "Belum Diuji",
      }));

    if (!assignments.length) {
      document.querySelector("#assignment-dialog").close();
      window.showToast("info", "Penugasan Sudah Ada", "Semua anggota majlis sudah memiliki penugasan yang sama.");
      return;
    }

    button.disabled = true;
    errorElement.hidden = true;
    try {
      const { data, error } = await supabase
        .from("alquran_ujian")
        .insert(assignments)
        .select("id");
      if (error) throw error;
      if (!data || data.length !== assignments.length) throw new Error("Seluruh penugasan tidak berhasil disimpan.");
      document.querySelector("#assignment-dialog").close();
      if (!await refreshAdminAfterMutation("Penugasan berhasil disimpan")) return;
      window.showToast(
        "success",
        "Penugasan Disimpan",
        `${assignments.length} anggota ${majlis.nama_majlis} ditugaskan ke ${examiner.nama || examiner.username}.`,
      );
    } catch (error) {
      errorElement.textContent = `Gagal menyimpan penugasan: ${error.message}`;
      errorElement.hidden = false;
      showError("Gagal menyimpan penugasan ujian", error);
    } finally {
      button.disabled = false;
    }
  }

  async function deleteExam(examId, button) {
    const exam = state.exams.find((item) => String(item.id) === String(examId));
    if (!exam) return;
    if (!window.confirm(`Hapus penugasan ujian ${getName(exam.santri_id)} pada ${formatExamDate(exam.tanggal_ujian)}?`)) return;
    button.disabled = true;
    try {
      const { data, error } = await supabase
        .from("alquran_ujian")
        .delete()
        .eq("id", exam.id)
        .select("id")
        .single();
      if (error) throw error;
      if (!data) throw new Error("Penugasan tidak ditemukan atau akses ditolak.");
      if (!await refreshAdminAfterMutation("Penugasan berhasil dihapus")) return;
      window.showToast("success", "Penugasan Dihapus", "Penugasan ujian berhasil dihapus.");
    } catch (error) {
      button.disabled = false;
      showError("Gagal menghapus penugasan ujian", error);
    }
  }

  function openScoreDialog(examId) {
    const exam = state.exams.find((item) => String(item.id) === String(examId));
    if (!exam) return;
    document.querySelector("#score-assignment-id").value = String(exam.id);
    document.querySelector("#score-student-label").textContent = `${getName(exam.santri_id)} · ${exam.materi_ujian || "Materi belum ditentukan"}`;
    document.querySelector("#score-kelancaran").value = exam.nilai_kelancaran ?? "";
    document.querySelector("#score-tajwid").value = exam.nilai_tajwid ?? "";
    document.querySelector("#score-fashahah").value = exam.nilai_fashahah ?? "";
    document.querySelector("#score-average").value = displayAverage(exam) === "—" ? "" : displayAverage(exam);
    document.querySelector("#score-status").value = exam.status_ujian || "Belum Diuji";
    document.querySelector("#score-note").value = exam.catatan_evaluasi || "";
    document.querySelector("#score-error").hidden = true;
    document.querySelector("#score-dialog").showModal();
  }

  function updateAverageField() {
    const values = ["#score-kelancaran", "#score-tajwid", "#score-fashahah"]
      .map((selector) => document.querySelector(selector).value);
    const average = values.every((value) => value !== "")
      ? Math.round((values.map(Number).reduce((sum, score) => sum + score, 0) / values.length) * 100) / 100
      : "";
    document.querySelector("#score-average").value = average === "" ? "" : average.toFixed(2);
  }

  async function saveScore(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const id = document.querySelector("#score-assignment-id").value;
    const scores = [
      Number(document.querySelector("#score-kelancaran").value),
      Number(document.querySelector("#score-tajwid").value),
      Number(document.querySelector("#score-fashahah").value),
    ];
    const errorElement = document.querySelector("#score-error");
    const button = form.querySelector('button[type="submit"]');
    if (scores.some((score) => !Number.isFinite(score) || score < 0 || score > 100)) {
      errorElement.textContent = "Nilai setiap kategori harus berada pada rentang 0–100.";
      errorElement.hidden = false;
      return;
    }
    const values = {
      nilai_kelancaran: scores[0],
      nilai_tajwid: scores[1],
      nilai_fashahah: scores[2],
      status_ujian: document.querySelector("#score-status").value,
      catatan_evaluasi: document.querySelector("#score-note").value.trim() || null,
    };
    button.disabled = true;
    errorElement.hidden = true;
    try {
      const { data, error } = await supabase
        .from("alquran_ujian")
        .update(values)
        .eq("id", id)
        .eq("penguji_user_id", session.id)
        .select("id")
        .single();
      if (error) throw error;
      if (!data) throw new Error("Nilai tidak tersimpan. Periksa penugasan dan hak akses akun.");
      document.querySelector("#score-dialog").close();
      if (!await refreshJudgeAfterMutation("Nilai ujian berhasil disimpan")) return;
      window.showToast("success", "Nilai Disimpan", "Nilai ujian berhasil diperbarui.");
    } catch (error) {
      errorElement.textContent = `Gagal menyimpan nilai: ${error.message}`;
      errorElement.hidden = false;
      showError("Gagal menyimpan nilai ujian", error);
    } finally {
      button.disabled = false;
    }
  }

  function switchTab(tabName) {
    document.querySelectorAll(".alquran-tab").forEach((button) => {
      const active = button.dataset.tab === tabName;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll(".alquran-panel").forEach((panel) => {
      panel.hidden = panel.dataset.panel !== tabName;
    });
  }

  document.querySelectorAll("[data-close-dialog]").forEach((button) => {
    button.addEventListener("click", () => button.closest("dialog").close());
  });
  document.querySelector("#majlis-form").addEventListener("submit", saveMajlis);
  document.querySelector("#majlis-search").addEventListener("input", renderMajlis);
  document.querySelector("#member-picker-search").addEventListener("input", renderPicker);
  document.querySelector("#mutasi-search").addEventListener("input", renderMutationResults);
  document.querySelector("#mutasi-destination").addEventListener("change", (event) => {
    document.querySelector("#move-member-button").disabled = !event.currentTarget.value;
    document.querySelector("#mutasi-error").hidden = true;
  });
  document.querySelector("#move-member-button").addEventListener("click", moveMember);
  document.querySelector("#penguji-form").addEventListener("submit", createExaminer);
  document.querySelector("#assignment-form").addEventListener("submit", createAssignment);
  document.querySelector("#assignment-majlis").addEventListener("change", updateAssignmentMemberCount);
  document.querySelector("#add-assignment-material").addEventListener("click", addAssignmentMaterial);
  document.querySelector("#score-form").addEventListener("submit", saveScore);
  ["#score-kelancaran", "#score-tajwid", "#score-fashahah"].forEach((selector) => {
    document.querySelector(selector).addEventListener("input", updateAverageField);
  });

  document.querySelector("#add-majlis-button").addEventListener("click", () => openMajlisForm());
  document.querySelector("#open-mutasi-button").addEventListener("click", openMutasiDialog);
  document.querySelector("#add-penguji-button").addEventListener("click", openExaminerForm);
  document.querySelector("#assign-student-button").addEventListener("click", openAssignmentForm);
  document.querySelectorAll(".alquran-tab").forEach((button) => {
    button.addEventListener("click", () => switchTab(button.dataset.tab));
  });

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const { action, majlisId, santriId, memberId, userId, examId } = button.dataset;
    if (action === "add-member") {
      if (button.closest("#member-picker-results")) addMember(santriId, majlisId, button);
      else openPicker("member", majlisId);
    } else if (action === "choose-muallim") {
      openPicker("muallim", majlisId);
    } else if (action === "set-muallim") {
      setMuallim(santriId, majlisId, button);
    } else if (action === "detail") {
      openMajlisDetails(majlisId);
    } else if (action === "edit") {
      openMajlisForm(findMajlis(majlisId));
    } else if (action === "delete") {
      deleteMajlis(findMajlis(majlisId));
    } else if (action === "remove-member") {
      removeMember(memberId, button);
    } else if (action === "select-move") {
      selectMove(memberId, button);
    } else if (action === "reset-password") {
      resetExaminerPassword(userId, button);
    } else if (action === "delete-examiner") {
      deleteExaminer(userId, button);
    } else if (action === "edit-score") {
      openScoreDialog(examId);
    } else if (action === "mutate-majlis") {
      openMutationForStudent(santriId);
    } else if (action === "delete-exam") {
      deleteExam(examId, button);
    } else if (action === "remove-assignment-material") {
      removeAssignmentMaterial(button);
    }
  });

  if (!supabase) {
    showLoadError(new Error("Koneksi Supabase belum tersedia."));
    return;
  }

  if (role === "penguji_alquran") {
    judgeWorkspace.hidden = false;
    loadJudgeData().catch(showLoadError);
  } else if (role === "superadmin" || role === "admin_alquran") {
    adminWorkspace.hidden = false;
    loadAdminData().catch(showLoadError);
  } else {
    showLoadError(new Error("Role akun tidak memiliki akses ke modul Al-Qur'an."));
  }
})();
