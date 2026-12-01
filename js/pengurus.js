(() => {
  const supabase = window.portalSupabaseClient;
  const isSuperadmin = window.portalUserRole === "superadmin";
  const tableBody = document.querySelector("#pengurus-table-body");
  const saveButton = document.querySelector("#save-assignments-button");
  const saveStatus = document.querySelector("#pengurus-save-status");
  const manageButton = document.querySelector("#manage-jabatan-button");
  const jabatanDialog = document.querySelector("#jabatan-dialog");
  const jabatanList = document.querySelector("#jabatan-list");
  const jabatanForm = document.querySelector("#jabatan-form");
  const jabatanFormError = document.querySelector("#jabatan-form-error");
  const santriPickerDialog = document.querySelector("#santri-picker-dialog");
  const santriSearch = document.querySelector("#santri-search");
  const santriPickerResults = document.querySelector("#santri-picker-results");
  const positions = [];
  const students = [];
  const assignments = new Map();
  let activePositionId = "";
  let loading = false;
  let ready = false;
  let saving = false;

  function showError(title, error) {
    console.error(title, error);
    window.showToast("error", title, error.message || "Terjadi kesalahan yang tidak diketahui.");
  }

  function setTableMessage(message) {
    tableBody.replaceChildren();
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.className = "pengurus-empty-state";
    cell.colSpan = 3;
    cell.textContent = message;
    row.append(cell);
    tableBody.append(row);
  }

  function getStudentRecordId(student) {
    return student.id ?? student.id_santri ?? student.nis ?? null;
  }

  function getStudentDisplayId(student) {
    return student.displayId ?? student.id_santri ?? student.nis ?? getStudentRecordId(student);
  }

  function getStudentLabel(student) {
    return `${student.nama} · ${getStudentDisplayId(student)}`;
  }

  function sortPositions() {
    positions.sort((left, right) => {
      const leftOrder = Number(left.urutan);
      const rightOrder = Number(right.urutan);
      if (Number.isFinite(leftOrder) && Number.isFinite(rightOrder) && leftOrder !== rightOrder) {
        return leftOrder - rightOrder;
      }
      return String(left.kode).localeCompare(String(right.kode), "id");
    });
  }

  async function fetchStudents() {
    const { data, error } = await supabase
      .from("santri")
      .select("*")
      .order("nama", { ascending: true });
    if (error) throw error;

    return (data || []).map((record) => {
      const id = getStudentRecordId(record);
      if (id === null || id === undefined || !String(id).trim()) {
        throw new TypeError("Ada data santri yang tidak memiliki ID.");
      }
      return {
        id,
        displayId: getStudentDisplayId(record),
        nama: String(record.nama || "").trim() || "Tanpa nama",
      };
    });
  }

  function findStudent(id) {
    return students.find((student) => String(student.id) === String(id));
  }

  function createActionButton(label, action, positionId, icon) {
    const button = document.createElement("button");
    button.className = "pengurus-icon-button";
    button.type = "button";
    button.dataset.action = action;
    button.dataset.jabatanId = String(positionId);
    button.setAttribute("aria-label", label);
    button.title = label;
    button.innerHTML = icon;
    return button;
  }

  function renderTable() {
    tableBody.replaceChildren();
    saveButton.hidden = positions.length === 0;
    saveButton.disabled = !ready || loading || saving || positions.length === 0;

    if (!positions.length) {
      setTableMessage("Daftar jabatan masih kosong. Hanya Superadmin yang dapat menambahkan daftar jabatan.");
      return;
    }

    positions.forEach((position) => {
      const positionId = String(position.id);
      const assignment = assignments.get(positionId) || {
        pengurusId: null,
        santriId: null,
        tglSk: "",
        keterangan: "",
      };
      const row = document.createElement("tr");
      row.dataset.jabatanId = positionId;

      const positionCell = document.createElement("td");
      const positionContent = document.createElement("div");
      positionContent.className = "pengurus-position";
      if (isSuperadmin) {
        const actions = document.createElement("div");
        actions.className = "jabatan-row-actions";
        actions.append(
          createActionButton(
            "Edit jabatan",
            "edit-jabatan",
            positionId,
            '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="m16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg>',
          ),
          createActionButton(
            "Hapus jabatan",
            "delete-jabatan",
            positionId,
            '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5"/></svg>',
          ),
        );
        positionContent.append(actions);
      }
      const code = document.createElement("span");
      code.className = "jabatan-code";
      code.textContent = position.kode;
      const name = document.createElement("strong");
      name.className = "jabatan-name";
      name.textContent = position.nama_jabatan;
      positionContent.append(code, name);
      positionCell.append(positionContent);

      const studentCell = document.createElement("td");
      const studentControls = document.createElement("div");
      studentControls.className = "pengurus-student-controls";
      const studentInput = document.createElement("input");
      studentInput.className = "pengurus-student-input";
      studentInput.type = "text";
      studentInput.readOnly = true;
      studentInput.dataset.action = "choose-student";
      studentInput.dataset.jabatanId = positionId;
      studentInput.value = assignment.santriId
        ? (findStudent(assignment.santriId)
          ? getStudentLabel(findStudent(assignment.santriId))
          : `ID ${assignment.santriId}`)
        : "";
      studentInput.placeholder = "Klik untuk memilih santri";
      studentInput.setAttribute("aria-label", `Pemangku untuk ${position.nama_jabatan}`);
      studentInput.title = `Klik untuk memilih santri pada jabatan ${position.nama_jabatan}`;
      studentInput.setAttribute("role", "button");
      studentInput.setAttribute("aria-haspopup", "dialog");
      const clearButton = document.createElement("button");
      clearButton.className = "pengurus-clear-button";
      clearButton.type = "button";
      clearButton.dataset.action = "clear-student";
      clearButton.dataset.jabatanId = positionId;
      clearButton.textContent = "×";
      clearButton.title = "Kosongkan pemangku";
      clearButton.setAttribute("aria-label", `Kosongkan pemangku ${position.nama_jabatan}`);
      clearButton.disabled = !assignment.santriId;
      studentControls.append(studentInput, clearButton);
      studentCell.append(studentControls);

      const dateCell = document.createElement("td");
      const dateInput = document.createElement("input");
      dateInput.className = "pengurus-date-input";
      dateInput.type = "date";
      dateInput.value = assignment.tglSk || "";
      dateInput.dataset.action = "set-date";
      dateInput.dataset.jabatanId = positionId;
      dateInput.setAttribute("aria-label", `Tanggal SK untuk ${position.nama_jabatan}`);
      dateCell.append(dateInput);

      row.append(positionCell, studentCell, dateCell);
      tableBody.append(row);
    });
  }

  function renderJabatanList() {
    jabatanList.replaceChildren();
    if (!positions.length) {
      const empty = document.createElement("p");
      empty.className = "jabatan-list-empty";
      empty.textContent = "Belum ada jabatan. Tambahkan daftar jabatan terlebih dahulu.";
      jabatanList.append(empty);
      return;
    }

    positions.forEach((position) => {
      const item = document.createElement("div");
      item.className = "jabatan-list-item";
      const description = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = `${position.kode} · ${position.nama_jabatan}`;
      const order = document.createElement("small");
      order.textContent = `Urutan ${position.urutan}`;
      description.append(title, order);
      item.append(description);
      if (isSuperadmin) {
        const actions = document.createElement("div");
        actions.className = "jabatan-list-actions";
        const edit = document.createElement("button");
        edit.className = "button-secondary";
        edit.type = "button";
        edit.dataset.action = "edit-jabatan";
        edit.dataset.jabatanId = String(position.id);
        edit.textContent = "Edit";
        const remove = document.createElement("button");
        remove.className = "button-secondary jabatan-delete-button";
        remove.type = "button";
        remove.dataset.action = "delete-jabatan";
        remove.dataset.jabatanId = String(position.id);
        remove.textContent = "Hapus";
        actions.append(edit, remove);
        item.append(actions);
      }
      jabatanList.append(item);
    });
  }

  function openJabatanForm(position = null) {
    jabatanForm.reset();
    document.querySelector("#jabatan-record-id").value = position?.id || "";
    document.querySelector("#jabatan-kode").value = position?.kode || "";
    document.querySelector("#jabatan-nama").value = position?.nama_jabatan || "";
    document.querySelector("#jabatan-urutan").value = position?.urutan ?? positions.length + 1;
    jabatanFormError.hidden = true;
    jabatanForm.hidden = false;
    document.querySelector("#jabatan-kode").focus();
  }

  function closeJabatanForm() {
    jabatanForm.reset();
    jabatanForm.hidden = true;
    jabatanFormError.hidden = true;
    document.querySelector("#jabatan-record-id").value = "";
  }

  async function deleteJabatan(position) {
    const confirmed = await window.confirmToast(
      "Konfirmasi hapus jabatan",
      `Hapus jabatan ${position.kode} · ${position.nama_jabatan}?`,
    );
    if (!confirmed) return;

    try {
      const { data, error } = await supabase
        .from("jabatan")
        .delete()
        .eq("id", position.id)
        .select("id")
        .single();
      if (error) throw error;
      if (!data) throw new Error("Jabatan tidak ditemukan atau akses ditolak.");

      const index = positions.findIndex((item) => String(item.id) === String(position.id));
      if (index >= 0) positions.splice(index, 1);
      assignments.delete(String(position.id));
      renderJabatanList();
      renderTable();
      window.showToast("success", "Jabatan Dihapus", `${position.nama_jabatan} berhasil dihapus.`);
      if (!positions.length) {
        window.showToast(
          "warning",
          "Jabatan Belum Tersedia",
          "Daftar jabatan masih kosong. Hanya Superadmin yang dapat menambahkan daftar jabatan.",
        );
      }
    } catch (error) {
      showError("Gagal menghapus jabatan", error);
    }
  }

  function renderStudentResults() {
    const query = santriSearch.value.trim().toLocaleLowerCase("id");
    const filtered = students.filter((student) => (
      !query
      || student.nama.toLocaleLowerCase("id").includes(query)
      || String(student.displayId).toLocaleLowerCase("id").includes(query)
      || String(student.id).toLocaleLowerCase("id").includes(query)
    ));
    santriPickerResults.replaceChildren();
    if (!filtered.length) {
      const empty = document.createElement("p");
      empty.className = "santri-picker-empty";
      empty.textContent = students.length ? "Tidak ada santri yang cocok dengan pencarian." : "Data santri belum tersedia.";
      santriPickerResults.append(empty);
      return;
    }

    filtered.forEach((student) => {
      const button = document.createElement("button");
      button.className = "santri-picker-option";
      button.type = "button";
      button.dataset.santriId = String(student.id);
      button.setAttribute("role", "option");
      const name = document.createElement("strong");
      name.textContent = student.nama;
      const id = document.createElement("small");
      id.textContent = `ID ${student.displayId}`;
      button.append(name, id);
      santriPickerResults.append(button);
    });
  }

  async function openSantriPicker(positionId) {
    activePositionId = positionId;
    santriSearch.value = "";
    santriPickerResults.replaceChildren();
    const loadingMessage = document.createElement("p");
    loadingMessage.className = "santri-picker-empty";
    loadingMessage.textContent = "Memuat data santri...";
    santriPickerResults.append(loadingMessage);
    santriPickerDialog.showModal();
    santriSearch.focus();

    try {
      const freshStudents = await fetchStudents();
      students.splice(0, students.length, ...freshStudents);
      renderStudentResults();
    } catch (error) {
      setPickerError(error);
    }
  }

  function setPickerError(error) {
    santriPickerResults.replaceChildren();
    const message = document.createElement("p");
    message.className = "santri-picker-empty";
    message.textContent = `Data santri gagal dimuat: ${error.message}`;
    santriPickerResults.append(message);
    showError("Gagal memuat data santri", error);
  }

  function closeSantriPicker() {
    if (santriPickerDialog.open) santriPickerDialog.close();
    activePositionId = "";
  }

  function updateAssignmentDate(positionId, value) {
    const assignment = assignments.get(positionId);
    if (!assignment) return;
    assignment.tglSk = value;
  }

  async function saveAssignments() {
    if (saving || !positions.length) return;
    const hasNewAssignment = positions.some((position) => {
      const assignment = assignments.get(String(position.id));
      return assignment && !assignment.pengurusId && (assignment.santriId || assignment.tglSk);
    });
    if (hasNewAssignment && !window.crypto?.randomUUID) {
      window.showToast("error", "Tidak Dapat Menyimpan", "Browser ini tidak mendukung pembuatan ID untuk data pengurus.");
      return;
    }

    const payload = [];
    positions.forEach((position) => {
      const assignment = assignments.get(String(position.id));
      if (!assignment) return;
      if (!assignment.pengurusId && !assignment.santriId && !assignment.tglSk) return;
      const record = {
        jabatan_id: position.id,
        santri_id: assignment.santriId || null,
        tgl_sk: assignment.tglSk || null,
        keterangan: assignment.keterangan || "",
      };
      if (assignment.pengurusId) record.id = assignment.pengurusId;
      else record.id = window.crypto.randomUUID();
      payload.push(record);
    });
    if (!payload.length) {
      window.showToast("info", "Belum Ada Perubahan", "Pilih pemangku atau tanggal SK sebelum menyimpan.");
      return;
    }

    saving = true;
    saveButton.disabled = true;
    saveStatus.textContent = "Menyimpan...";
    tableBody.querySelectorAll("button, input").forEach((control) => {
      control.disabled = true;
    });
    try {
      const { data, error } = await supabase
        .from("pengurus")
        .upsert(payload, { onConflict: "id" })
        .select("id, jabatan_id, santri_id, tgl_sk, keterangan");
      if (error) throw error;
      if (!data || data.length !== payload.length) {
        throw new Error("Jumlah data tersimpan tidak sesuai dengan perubahan yang dikirim.");
      }

      data.forEach((record) => {
        assignments.set(String(record.jabatan_id), {
          pengurusId: record.id,
          santriId: record.santri_id,
          tglSk: record.tgl_sk || "",
          keterangan: record.keterangan || "",
        });
      });
      saveStatus.textContent = "Perubahan tersimpan.";
      renderTable();
      window.showToast("success", "Perubahan Tersimpan", "Data pemangku jabatan dan tanggal SK berhasil disimpan.");
    } catch (error) {
      saveStatus.textContent = "";
      showError("Gagal menyimpan perubahan pengurus", error);
    } finally {
      saving = false;
      saveButton.disabled = positions.length === 0;
      tableBody.querySelectorAll("button, input").forEach((control) => {
        control.disabled = control.dataset.action === "clear-student"
          ? !assignments.get(control.dataset.jabatanId)?.santriId
          : false;
      });
    }
  }

  manageButton.hidden = !isSuperadmin;
  document.querySelector("#add-jabatan-button").hidden = !isSuperadmin;
  manageButton.addEventListener("click", () => {
    renderJabatanList();
    closeJabatanForm();
    jabatanDialog.showModal();
  });
  document.querySelector("#close-jabatan-dialog").addEventListener("click", () => jabatanDialog.close());
  document.querySelector("#add-jabatan-button").addEventListener("click", () => openJabatanForm());
  document.querySelector("#cancel-jabatan-form").addEventListener("click", closeJabatanForm);
  document.querySelector("#close-santri-picker").addEventListener("click", closeSantriPicker);
  document.querySelector("#cancel-santri-picker").addEventListener("click", closeSantriPicker);
  santriSearch.addEventListener("input", renderStudentResults);
  saveButton.addEventListener("click", saveAssignments);

  jabatanList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const position = positions.find((item) => String(item.id) === button.dataset.jabatanId);
    if (!position) return;
    if (button.dataset.action === "edit-jabatan") openJabatanForm(position);
    if (button.dataset.action === "delete-jabatan") deleteJabatan(position);
  });

  jabatanForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!jabatanForm.reportValidity()) return;

    const recordId = document.querySelector("#jabatan-record-id").value;
    const urutan = Number(document.querySelector("#jabatan-urutan").value);
    if (!Number.isInteger(urutan) || urutan < 1) {
      jabatanFormError.textContent = "Urutan harus berupa bilangan bulat positif.";
      jabatanFormError.hidden = false;
      return;
    }
    const values = {
      kode: document.querySelector("#jabatan-kode").value.trim().toLocaleUpperCase("id"),
      nama_jabatan: document.querySelector("#jabatan-nama").value.trim(),
      urutan,
    };
    const submitButton = jabatanForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    jabatanFormError.hidden = true;
    try {
      const query = recordId
        ? supabase.from("jabatan").update(values).eq("id", recordId)
        : supabase.from("jabatan").insert(values);
      const { data, error } = await query.select("id, kode, nama_jabatan, urutan").single();
      if (error) throw error;
      if (!data) throw new Error("Jabatan gagal disimpan.");

      const existingIndex = positions.findIndex((position) => String(position.id) === String(data.id));
      if (existingIndex < 0) {
        positions.push(data);
        assignments.set(String(data.id), {
          pengurusId: null,
          santriId: null,
          tglSk: "",
          keterangan: "",
        });
      } else positions[existingIndex] = data;
      sortPositions();
      closeJabatanForm();
      renderJabatanList();
      renderTable();
      window.showToast("success", "Jabatan Tersimpan", `${data.nama_jabatan} berhasil disimpan.`);
    } catch (error) {
      jabatanFormError.textContent = `Gagal menyimpan jabatan: ${error.message}`;
      jabatanFormError.hidden = false;
    } finally {
      submitButton.disabled = false;
    }
  });

  tableBody.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const positionId = button.dataset.jabatanId;
    if (button.dataset.action === "choose-student") openSantriPicker(positionId);
    if (button.dataset.action === "clear-student") {
      const assignment = assignments.get(positionId);
      if (!assignment) return;
      assignment.santriId = null;
      saveStatus.textContent = "";
      renderTable();
    }
  });
  tableBody.addEventListener("keydown", (event) => {
    if (event.target.dataset.action !== "choose-student") return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    openSantriPicker(event.target.dataset.jabatanId);
  });
  tableBody.addEventListener("input", (event) => {
    if (event.target.dataset.action !== "set-date") return;
    updateAssignmentDate(event.target.dataset.jabatanId, event.target.value);
    saveStatus.textContent = "";
  });
  santriPickerResults.addEventListener("click", (event) => {
    const button = event.target.closest("[data-santri-id]");
    if (!button) return;
    const student = students.find((item) => String(item.id) === button.dataset.santriId);
    const assignment = assignments.get(activePositionId);
    if (!student || !assignment) return;
    assignment.santriId = student.id;
    saveStatus.textContent = "";
    closeSantriPicker();
    renderTable();
  });

  [jabatanDialog, santriPickerDialog].forEach((dialog) => {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
  });

  async function initialize() {
    loading = true;
    saveStatus.textContent = "Memuat data...";
    try {
      if (!supabase) throw new Error("Koneksi Supabase belum tersedia.");
      const { data: jabatanData, error: jabatanError } = await supabase
        .from("jabatan")
        .select("id, kode, nama_jabatan, urutan")
        .order("urutan", { ascending: true })
        .order("kode", { ascending: true });
      if (jabatanError) throw jabatanError;
      positions.splice(0, positions.length, ...(jabatanData || []));
      sortPositions();

      if (!positions.length) {
        ready = true;
        saveStatus.textContent = "";
        renderTable();
        window.showToast(
          "warning",
          "Jabatan Belum Tersedia",
          "Daftar jabatan masih kosong. Hanya Superadmin yang dapat menambahkan daftar jabatan.",
        );
        return;
      }

      const [pengurusResult, santriResult] = await Promise.all([
        supabase.from("pengurus").select("id, jabatan_id, santri_id, tgl_sk, keterangan"),
        fetchStudents(),
      ]);
      if (pengurusResult.error) throw pengurusResult.error;
      students.splice(0, students.length, ...santriResult);

      const assignmentByPosition = new Map();
      (pengurusResult.data || []).forEach((record) => {
        assignmentByPosition.set(String(record.jabatan_id), record);
      });
      positions.forEach((position) => {
        const current = assignmentByPosition.get(String(position.id));
        assignments.set(String(position.id), {
          pengurusId: current?.id || null,
          santriId: current?.santri_id || null,
          tglSk: current?.tgl_sk ? String(current.tgl_sk).slice(0, 10) : "",
          keterangan: current?.keterangan || "",
        });
      });
      ready = true;
      saveStatus.textContent = "";
      renderTable();
      if (!students.length) {
        window.showToast("warning", "Santri Belum Tersedia", "Belum ada data santri yang dapat dipilih sebagai pemangku jabatan.");
      }
    } catch (error) {
      ready = false;
      saveButton.hidden = true;
      setTableMessage(`Data pengurus gagal dimuat: ${error.message}`);
      saveStatus.textContent = "";
      showError("Gagal memuat struktur pengurus", error);
    } finally {
      loading = false;
      saveButton.disabled = !ready || positions.length === 0 || saving;
    }
  }

  initialize();
})();
