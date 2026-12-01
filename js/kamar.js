(() => {
  const supabase = window.portalSupabaseClient;
  const tableBody = document.querySelector("#kamar-table-body");
  const tableSearch = document.querySelector("#kamar-search");
  const kamarFormDialog = document.querySelector("#kamar-form-dialog");
  const kamarForm = document.querySelector("#kamar-form");
  const kamarFormError = document.querySelector("#kamar-form-error");
  const anggotaDialog = document.querySelector("#anggota-dialog");
  const anggotaResults = document.querySelector("#anggota-results");
  const anggotaSearch = document.querySelector("#anggota-search");
  const ketuaDialog = document.querySelector("#ketua-dialog");
  const ketuaResults = document.querySelector("#ketua-results");
  const detailDialog = document.querySelector("#kamar-detail-dialog");
  const detailSummary = document.querySelector("#kamar-detail-summary");
  const detailMembers = document.querySelector("#kamar-detail-members");
  const mutasiDialog = document.querySelector("#mutasi-dialog");
  const mutasiSearch = document.querySelector("#mutasi-search");
  const mutasiResults = document.querySelector("#mutasi-results");
  const mutasiSelection = document.querySelector("#mutasi-selection");
  const mutasiDestination = document.querySelector("#mutasi-destination");
  const mutasiError = document.querySelector("#mutasi-error");
  const moveStudentButton = document.querySelector("#move-student-button");
  const state = {
    rooms: [],
    memberships: [],
    students: [],
    activeRoomId: "",
    activeMove: null,
    moving: false,
  };

  function showError(title, error) {
    console.error(title, error);
    window.showToast("error", title, error.message || "Terjadi kesalahan yang tidak diketahui.");
  }

  function setMessage(container, message) {
    container.replaceChildren();
    const item = document.createElement("p");
    item.className = "kamar-picker-empty";
    item.textContent = message;
    container.append(item);
  }

  function setTableMessage(message) {
    tableBody.replaceChildren();
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.className = "kamar-empty-state";
    cell.colSpan = 5;
    cell.textContent = message;
    row.append(cell);
    tableBody.append(row);
  }

  function getStudentId(student) {
    return student?.id ?? null;
  }

  function getStudentDisplayId(student) {
    return student?.id_santri ?? student?.nis ?? getStudentId(student) ?? "—";
  }

  function findRoom(roomId) {
    return state.rooms.find((room) => String(room.id) === String(roomId));
  }

  function findStudent(studentId) {
    return state.students.find((student) => String(getStudentId(student)) === String(studentId));
  }

  function getRoomMembers(roomId) {
    return state.memberships.filter((membership) => String(membership.kamar_id) === String(roomId));
  }

  async function fetchRooms() {
    const { data, error } = await supabase
      .from("kamar")
      .select("id, kode_kamar, nama_kamar, ketua_santri_id")
      .order("kode_kamar", { ascending: true });
    if (error) throw error;
    return data || [];
  }

  async function fetchMemberships() {
    const { data, error } = await supabase
      .from("kamar_anggota")
      .select("id, kamar_id, santri_id");
    if (error) throw error;
    return data || [];
  }

  async function fetchStudents() {
    const { data, error } = await supabase
      .from("santri")
      .select("*")
      .order("nama", { ascending: true });
    if (error) throw error;

    const records = data || [];
    if (records.some((student) => getStudentId(student) === null || getStudentId(student) === undefined)) {
      throw new TypeError("Ada data santri yang tidak memiliki ID.");
    }
    return records;
  }

  async function loadRoster() {
    const [memberships, students] = await Promise.all([fetchMemberships(), fetchStudents()]);
    state.memberships.splice(0, state.memberships.length, ...memberships);
    state.students.splice(0, state.students.length, ...students);
  }

  async function loadData() {
    if (!supabase) throw new Error("Koneksi Supabase belum tersedia.");
    const [rooms, memberships, students] = await Promise.all([
      fetchRooms(),
      fetchMemberships(),
      fetchStudents(),
    ]);
    state.rooms.splice(0, state.rooms.length, ...rooms);
    state.memberships.splice(0, state.memberships.length, ...memberships);
    state.students.splice(0, state.students.length, ...students);
    renderTable();
  }

  function createActionButton(label, action, roomId, className = "button-secondary") {
    const button = document.createElement("button");
    button.className = `${className} kamar-row-action`;
    button.type = "button";
    button.dataset.action = action;
    button.dataset.kamarId = String(roomId);
    button.textContent = label;
    button.setAttribute("aria-label", `${label} kamar`);
    return button;
  }

  function renderTable() {
    tableBody.replaceChildren();
    const query = tableSearch.value.trim().toLocaleLowerCase("id");
    const filteredRooms = state.rooms.filter((room) => {
      const leader = room.ketua_santri_id ? findStudent(room.ketua_santri_id) : null;
      const values = [
        room.kode_kamar,
        room.nama_kamar,
        leader?.nama,
        leader && getStudentDisplayId(leader),
      ];
      return values.some((value) => String(value ?? "").toLocaleLowerCase("id").includes(query));
    });

    if (!filteredRooms.length) {
      setTableMessage(
        state.rooms.length ? "Pencarian tidak menemukan kamar." : "Belum ada kamar. Tambahkan kamar pertama untuk memulai.",
      );
      return;
    }

    filteredRooms.forEach((room) => {
      const row = document.createElement("tr");
      row.dataset.kamarId = String(room.id);
      const codeCell = document.createElement("td");
      const code = document.createElement("span");
      code.className = "kamar-code";
      code.textContent = room.kode_kamar || "—";
      codeCell.append(code);

      const nameCell = document.createElement("td");
      nameCell.textContent = room.nama_kamar || "—";

      const leaderCell = document.createElement("td");
      const leader = room.ketua_santri_id ? findStudent(room.ketua_santri_id) : null;
      leaderCell.textContent = room.ketua_santri_id
        ? (leader?.nama || `ID ${room.ketua_santri_id}`)
        : "-";

      const countCell = document.createElement("td");
      countCell.className = "kamar-count-cell";
      countCell.textContent = String(getRoomMembers(room.id).length);

      const actionsCell = document.createElement("td");
      const actions = document.createElement("div");
      actions.className = "kamar-row-actions";
      actions.append(
        createActionButton("＋ Anggota", "add-member", room.id),
        createActionButton("Pilih Ketua", "choose-leader", room.id),
        createActionButton("Detail", "detail", room.id),
        createActionButton("Edit", "edit", room.id),
        createActionButton("Hapus", "delete", room.id, "button-secondary kamar-delete-action"),
      );
      actionsCell.append(actions);
      row.append(codeCell, nameCell, leaderCell, countCell, actionsCell);
      tableBody.append(row);
    });
  }

  async function openKamarForm(room = null) {
    kamarForm.reset();
    kamarFormError.hidden = true;
    document.querySelector("#kamar-record-id").value = room?.id || "";
    const codeInput = document.querySelector("#kode-kamar");
    codeInput.readOnly = true;
    codeInput.value = room?.kode_kamar || "";
    if (!room) {
      try {
        codeInput.value = await window.generateSequentialCode({
          table: "kamar",
          column: "kode_kamar",
          prefix: "KM-",
          digits: 2,
        });
      } catch (error) {
        kamarFormError.textContent = `Gagal membuat kode kamar: ${error.message}`;
        kamarFormError.hidden = false;
        showError("Gagal membuat kode kamar otomatis", error);
        return;
      }
    }
    document.querySelector("#nama-kamar").value = room?.nama_kamar || "";
    document.querySelector("#kamar-form-title").textContent = room ? "Edit Kamar" : "Tambah Kamar";
    kamarFormDialog.showModal();
    document.querySelector("#nama-kamar").focus();
  }

  async function saveKamar(event) {
    event.preventDefault();
    if (!kamarForm.reportValidity()) return;

    const recordId = document.querySelector("#kamar-record-id").value;
    const values = {
      kode_kamar: document.querySelector("#kode-kamar").value.trim(),
      nama_kamar: document.querySelector("#nama-kamar").value.trim(),
    };
    if (!values.kode_kamar || !values.nama_kamar) {
      kamarFormError.textContent = "ID kamar dan nama kamar wajib diisi.";
      kamarFormError.hidden = false;
      return;
    }
    const submitButton = kamarForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    kamarFormError.hidden = true;

    try {
      const query = recordId
        ? supabase.from("kamar").update(values).eq("id", recordId)
        : supabase.from("kamar").insert(values);
      const { data, error } = await query.select("id, kode_kamar, nama_kamar, ketua_santri_id").single();
      if (error) throw error;
      if (!data) throw new Error("Data kamar tidak berhasil disimpan.");

      kamarFormDialog.close();
      try {
        await loadData();
        window.showToast("success", "Kamar Tersimpan", `${data.nama_kamar} berhasil disimpan.`);
      } catch (refreshError) {
        showError("Kamar tersimpan, tetapi daftar gagal diperbarui", refreshError);
      }
    } catch (error) {
      kamarFormError.textContent = `Gagal menyimpan kamar: ${error.message}`;
      kamarFormError.hidden = false;
    } finally {
      submitButton.disabled = false;
    }
  }

  async function deleteKamar(room) {
    const confirmed = await window.confirmToast(
      "Konfirmasi hapus kamar",
      `Hapus ${room.nama_kamar} beserta seluruh keanggotaannya?`,
    );
    if (!confirmed) return;

    let membershipsRemoved = false;
    try {
      const { error: memberError } = await supabase
        .from("kamar_anggota")
        .delete()
        .eq("kamar_id", room.id);
      if (memberError) throw memberError;
      membershipsRemoved = true;

      const { data, error } = await supabase
        .from("kamar")
        .delete()
        .eq("id", room.id)
        .select("id")
        .single();
      if (error) throw error;
      if (!data) throw new Error("Kamar tidak ditemukan atau akses ditolak.");

      try {
        await loadData();
      } catch (refreshError) {
        showError("Kamar berhasil dihapus, tetapi daftar kamar gagal diperbarui", refreshError);
        return;
      }
      window.showToast("success", "Kamar Dihapus", `${room.nama_kamar} dan keanggotaannya berhasil dihapus.`);
    } catch (error) {
      showError(
        membershipsRemoved
          ? "Gagal menghapus kamar setelah keanggotaannya dikosongkan"
          : "Gagal menghapus kamar",
        error,
      );
    }
  }

  function createStudentOption(student, secondaryText, action, roomId) {
    const button = document.createElement("button");
    button.className = "kamar-picker-option";
    button.type = "button";
    button.dataset.santriId = String(getStudentId(student));
    button.dataset.action = action;
    if (roomId) button.dataset.kamarId = String(roomId);
    button.setAttribute("role", "option");

    const name = document.createElement("strong");
    name.textContent = student.nama || "Tanpa nama";
    const detail = document.createElement("small");
    detail.textContent = secondaryText;
    button.append(name, detail);
    return button;
  }

  function renderAvailableStudents() {
    const query = anggotaSearch.value.trim().toLocaleLowerCase("id");
    const assignedIds = new Set(state.memberships.map((member) => String(member.santri_id)));
    const available = state.students.filter((student) => {
      const studentId = String(getStudentId(student));
      const displayId = String(getStudentDisplayId(student));
      return !assignedIds.has(studentId)
        && [student.nama, displayId, studentId]
          .some((value) => String(value ?? "").toLocaleLowerCase("id").includes(query));
    });

    anggotaResults.replaceChildren();
    if (!available.length) {
      setMessage(
        anggotaResults,
        state.students.length ? "Tidak ada santri tersedia yang cocok dengan pencarian." : "Data santri belum tersedia.",
      );
      return;
    }

    available.forEach((student) => {
      anggotaResults.append(createStudentOption(
        student,
        `ID ${getStudentDisplayId(student)} · klik untuk menambahkan`,
        "add-member-to-room",
        state.activeRoomId,
      ));
    });
  }

  async function openAddMember(roomId) {
    const room = findRoom(roomId);
    if (!room) return;
    state.activeRoomId = String(room.id);
    document.querySelector("#anggota-room-label").textContent = room.nama_kamar;
    anggotaSearch.value = "";
    setMessage(anggotaResults, "Memuat daftar santri...");
    anggotaDialog.showModal();

    try {
      await loadRoster();
      renderAvailableStudents();
    } catch (error) {
      setMessage(anggotaResults, `Data santri gagal dimuat: ${error.message}`);
      showError("Gagal memuat santri yang tersedia", error);
    }
  }

  async function addMember(studentId, option) {
    const room = findRoom(state.activeRoomId);
    const student = findStudent(studentId);
    if (!room || !student || option.disabled) return;
    option.disabled = true;

    try {
      const { data, error } = await supabase
        .from("kamar_anggota")
        .insert({ kamar_id: room.id, santri_id: getStudentId(student) })
        .select("id, kamar_id, santri_id")
        .single();
      if (error) throw error;
      if (!data) throw new Error("Anggota kamar tidak berhasil ditambahkan.");

      anggotaDialog.close();
      try {
        await loadData();
        window.showToast("success", "Anggota Ditambahkan", `${student.nama} ditambahkan ke ${room.nama_kamar}.`);
      } catch (refreshError) {
        showError("Anggota ditambahkan, tetapi daftar kamar gagal diperbarui", refreshError);
      }
    } catch (error) {
      option.disabled = false;
      showError("Gagal menambahkan anggota kamar", error);
    }
  }

  function renderLeaderOptions(roomId) {
    const members = getRoomMembers(roomId);
    ketuaResults.replaceChildren();
    const availableMembers = members
      .map((membership) => findStudent(membership.santri_id))
      .filter(Boolean);

    if (!availableMembers.length) {
      setMessage(ketuaResults, "Belum ada anggota di kamar ini. Tambahkan anggota terlebih dahulu.");
      return;
    }

    availableMembers.forEach((student) => {
      ketuaResults.append(createStudentOption(
        student,
        `ID ${getStudentDisplayId(student)}`,
        "set-leader",
        roomId,
      ));
    });
  }

  async function openLeaderPicker(roomId) {
    const room = findRoom(roomId);
    if (!room) return;
    state.activeRoomId = String(room.id);
    document.querySelector("#ketua-room-label").textContent = room.nama_kamar;
    setMessage(ketuaResults, "Memuat anggota kamar...");
    ketuaDialog.showModal();

    try {
      await loadRoster();
      renderLeaderOptions(room.id);
    } catch (error) {
      setMessage(ketuaResults, `Anggota kamar gagal dimuat: ${error.message}`);
      showError("Gagal memuat anggota kamar", error);
    }
  }

  async function chooseLeader(studentId, option) {
    const room = findRoom(state.activeRoomId);
    const student = findStudent(studentId);
    if (!room || !student || option.disabled) return;
    option.disabled = true;

    try {
      const { data: membership, error: membershipError } = await supabase
        .from("kamar_anggota")
        .select("id")
        .eq("kamar_id", room.id)
        .eq("santri_id", getStudentId(student))
        .maybeSingle();
      if (membershipError) throw membershipError;
      if (!membership) throw new Error("Santri tersebut bukan lagi anggota kamar ini.");

      const { data, error } = await supabase
        .from("kamar")
        .update({ ketua_santri_id: getStudentId(student) })
        .eq("id", room.id)
        .select("id")
        .single();
      if (error) throw error;
      if (!data) throw new Error("Ketua kamar tidak berhasil diperbarui.");

      ketuaDialog.close();
      try {
        await loadData();
        window.showToast("success", "Ketua Kamar Diperbarui", `${student.nama} menjadi ketua ${room.nama_kamar}.`);
      } catch (refreshError) {
        showError("Ketua kamar diperbarui, tetapi daftar gagal diperbarui", refreshError);
      }
    } catch (error) {
      option.disabled = false;
      showError("Gagal memilih ketua kamar", error);
    }
  }

  function appendDetailRow(labelText, valueText) {
    const row = document.createElement("div");
    row.className = "kamar-detail-summary-item";
    const label = document.createElement("dt");
    label.textContent = labelText;
    const value = document.createElement("dd");
    value.textContent = valueText || "—";
    row.append(label, value);
    detailSummary.append(row);
  }

  function renderRoomDetails(roomId) {
    const room = findRoom(roomId);
    if (!room) {
      detailSummary.replaceChildren();
      setMessage(detailMembers, "Kamar tidak ditemukan.");
      return;
    }

    const leader = room.ketua_santri_id ? findStudent(room.ketua_santri_id) : null;
    const members = getRoomMembers(room.id);
    document.querySelector("#kamar-detail-title").textContent = room.nama_kamar || "Detail Kamar";
    detailSummary.replaceChildren();
    appendDetailRow("ID Kamar", room.kode_kamar);
    appendDetailRow("Nama Kamar", room.nama_kamar);
    appendDetailRow(
      "Ketua Kamar",
      room.ketua_santri_id ? (leader?.nama || `ID ${room.ketua_santri_id}`) : "-",
    );
    document.querySelector("#kamar-detail-member-count").textContent = `${members.length} santri`;
    detailMembers.replaceChildren();

    if (!members.length) {
      setMessage(detailMembers, "Belum ada anggota di kamar ini.");
      return;
    }

    members.forEach((membership) => {
      const student = findStudent(membership.santri_id);
      const row = document.createElement("div");
      row.className = "kamar-detail-member";
      const copy = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = student?.nama || `Santri ID ${membership.santri_id}`;
      const id = document.createElement("small");
      id.textContent = `ID ${student ? getStudentDisplayId(student) : membership.santri_id}`;
      copy.append(name, id);

      const removeButton = document.createElement("button");
      removeButton.className = "button-secondary kamar-eject-button";
      removeButton.type = "button";
      removeButton.dataset.action = "remove-member";
      removeButton.dataset.kamarId = String(room.id);
      removeButton.dataset.santriId = String(membership.santri_id);
      removeButton.textContent = "Keluarkan";
      row.append(copy, removeButton);
      detailMembers.append(row);
    });
  }

  async function openRoomDetails(roomId) {
    detailDialog.showModal();
    setMessage(detailMembers, "Memuat anggota kamar...");
    try {
      await loadData();
      renderRoomDetails(roomId);
    } catch (error) {
      setMessage(detailMembers, `Detail kamar gagal dimuat: ${error.message}`);
      showError("Gagal memuat detail kamar", error);
    }
  }

  async function removeMember(roomId, studentId, button) {
    const room = findRoom(roomId);
    const student = findStudent(studentId);
    const confirmed = window.confirm(
      `Keluarkan ${student?.nama || `santri ID ${studentId}`} dari ${room?.nama_kamar || "kamar ini"}?`,
    );
    if (!confirmed) return;
    button.disabled = true;
    let leaderCleared = false;

    try {
      if (!room) throw new Error("Kamar tidak ditemukan.");
      if (String(room.ketua_santri_id) === String(studentId)) {
        const { data: cleared, error: clearError } = await supabase
          .from("kamar")
          .update({ ketua_santri_id: null })
          .eq("id", room.id)
          .select("id")
          .single();
        if (clearError) throw clearError;
        if (!cleared) throw new Error("Ketua kamar gagal dikosongkan.");
        leaderCleared = true;
      }

      const { data, error } = await supabase
        .from("kamar_anggota")
        .delete()
        .eq("kamar_id", room.id)
        .eq("santri_id", studentId)
        .select("id")
        .single();
      if (error || !data) {
        const deleteError = error || new Error("Anggota tidak ditemukan atau akses ditolak.");
        if (leaderCleared) {
          const restoration = await supabase
            .from("kamar")
            .update({ ketua_santri_id: studentId })
            .eq("id", room.id)
            .select("id")
            .single();
          if (restoration.error || !restoration.data) {
            throw new Error(
              `Anggota gagal dikeluarkan (${deleteError.message}) dan ketua kamar tidak dapat dipulihkan (${restoration.error?.message || "data kamar tidak ditemukan"}).`,
            );
          }
        }
        throw deleteError;
      }

      try {
        await loadData();
      } catch (refreshError) {
        showError("Anggota berhasil dikeluarkan, tetapi daftar kamar gagal diperbarui", refreshError);
        return;
      }
      renderRoomDetails(room.id);
      window.showToast("success", "Anggota Dikeluarkan", `${student?.nama || "Santri"} dikeluarkan dari ${room.nama_kamar}.`);
    } catch (error) {
      button.disabled = false;
      showError("Gagal mengeluarkan anggota", error);
    }
  }

  function renderMutationResults() {
    const query = mutasiSearch.value.trim().toLocaleLowerCase("id");
    const assignedStudents = state.memberships
      .map((membership) => ({
        membership,
        student: findStudent(membership.santri_id),
        room: findRoom(membership.kamar_id),
      }))
      .filter(({ student, room }) => student && room)
      .filter(({ student, room }) => [
        student.nama,
        getStudentDisplayId(student),
        student.id,
        room.nama_kamar,
        room.kode_kamar,
      ].some((value) => String(value ?? "").toLocaleLowerCase("id").includes(query)));

    mutasiResults.replaceChildren();
    if (!assignedStudents.length) {
      setMessage(
        mutasiResults,
        state.memberships.length ? "Tidak ada santri yang cocok dengan pencarian." : "Belum ada santri yang terdaftar di kamar.",
      );
      return;
    }

    assignedStudents.forEach(({ membership, student, room }) => {
      const option = createStudentOption(
        student,
        `ID ${getStudentDisplayId(student)} · kamar asal: ${room.nama_kamar}`,
        "select-mutation-student",
        room.id,
      );
      option.dataset.roomName = room.nama_kamar;
      option.dataset.membershipId = String(membership.id);
      mutasiResults.append(option);
    });
  }

  function selectMutationStudent(studentId, sourceRoomId) {
    const student = findStudent(studentId);
    const sourceRoom = findRoom(sourceRoomId);
    if (!student || !sourceRoom) return;
    state.activeMove = { studentId: String(studentId), sourceRoomId: String(sourceRoomId) };

    const summary = document.querySelector("#mutasi-student-summary");
    summary.replaceChildren();
    const name = document.createElement("strong");
    name.textContent = student.nama || "Tanpa nama";
    const details = document.createElement("small");
    details.textContent = `ID ${getStudentDisplayId(student)} · kamar asal: ${sourceRoom.nama_kamar}`;
    summary.append(name, details);

    mutasiDestination.replaceChildren();
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Pilih kamar tujuan";
    mutasiDestination.append(placeholder);
    const destinations = state.rooms.filter((room) => String(room.id) !== String(sourceRoom.id));
    destinations.forEach((room) => {
      const option = document.createElement("option");
      option.value = String(room.id);
      option.textContent = `${room.kode_kamar} · ${room.nama_kamar}`;
      mutasiDestination.append(option);
    });
    if (!destinations.length) {
      placeholder.textContent = "Tidak ada kamar tujuan lain";
      mutasiDestination.disabled = true;
    } else {
      mutasiDestination.disabled = false;
    }
    moveStudentButton.disabled = true;
    mutasiError.hidden = true;
    mutasiSelection.hidden = false;
  }

  async function openMutationDialog() {
    mutasiSearch.value = "";
    state.activeMove = null;
    mutasiSelection.hidden = true;
    moveStudentButton.disabled = true;
    setMessage(mutasiResults, "Memuat data santri dan kamar...");
    mutasiDialog.showModal();

    try {
      await loadData();
      renderMutationResults();
    } catch (error) {
      setMessage(mutasiResults, `Data mutasi gagal dimuat: ${error.message}`);
      showError("Gagal memuat data mutasi kamar", error);
    }
  }

  async function moveStudent() {
    if (state.moving || !state.activeMove) return;
    const { studentId, sourceRoomId } = state.activeMove;
    const sourceRoom = findRoom(sourceRoomId);
    const destination = findRoom(mutasiDestination.value);
    const student = findStudent(studentId);
    if (!sourceRoom || !destination || !student || String(destination.id) === String(sourceRoom.id)) {
      mutasiError.textContent = "Pilih kamar tujuan yang berbeda dari kamar asal.";
      mutasiError.hidden = false;
      return;
    }

    state.moving = true;
    moveStudentButton.disabled = true;
    mutasiError.hidden = true;

    try {
      const { data: membership, error: membershipError } = await supabase
        .from("kamar_anggota")
        .select("id, kamar_id, santri_id")
        .eq("santri_id", studentId)
        .maybeSingle();
      if (membershipError) throw membershipError;
      if (!membership || String(membership.kamar_id) !== String(sourceRoom.id)) {
        throw new Error("Kamar asal santri sudah berubah. Muat ulang data sebelum mencoba kembali.");
      }

      const { data: moved, error: moveError } = await supabase
        .from("kamar_anggota")
        .update({ kamar_id: destination.id })
        .eq("id", membership.id)
        .select("id")
        .single();
      if (moveError) throw moveError;
      if (!moved) throw new Error("Santri tidak berhasil dipindahkan.");

      if (String(sourceRoom.ketua_santri_id) === String(studentId)) {
        const { data: cleared, error: clearError } = await supabase
          .from("kamar")
          .update({ ketua_santri_id: null })
          .eq("id", sourceRoom.id)
          .select("id")
          .single();
        if (clearError || !cleared) {
          const rollback = await supabase
            .from("kamar_anggota")
            .update({ kamar_id: sourceRoom.id })
            .eq("id", membership.id)
            .select("id")
            .single();
          if (rollback.error || !rollback.data) {
            throw new Error(
              `Ketua kamar gagal dikosongkan (${clearError?.message || "data kamar tidak ditemukan"}) dan pemindahan tidak dapat dibatalkan (${rollback.error?.message || "data anggota tidak ditemukan"}).`,
            );
          }
          throw clearError || new Error("Ketua kamar gagal dikosongkan; pemindahan dibatalkan.");
        }
      }

      mutasiDialog.close();
      window.showToast("success", "Mutasi Berhasil", `${student.nama} dipindahkan ke ${destination.nama_kamar}.`);
      try {
        await loadData();
      } catch (refreshError) {
        showError("Mutasi berhasil, tetapi daftar kamar gagal diperbarui", refreshError);
      }
    } catch (error) {
      mutasiError.textContent = error.message || "Santri gagal dipindahkan.";
      mutasiError.hidden = false;
      showError("Gagal memindahkan santri", error);
    } finally {
      state.moving = false;
      moveStudentButton.disabled = !mutasiDestination.value || mutasiDestination.disabled;
    }
  }

  async function initialize() {
    setTableMessage("Memuat data kamar...");
    try {
      await loadData();
    } catch (error) {
      setTableMessage(`Data kamar gagal dimuat: ${error.message}`);
      showError("Gagal memuat data kamar", error);
    }
  }

  document.querySelector("#add-kamar-button").addEventListener("click", () => openKamarForm());
  document.querySelector("#open-mutasi-button").addEventListener("click", openMutationDialog);
  document.querySelectorAll("[data-close-dialog]").forEach((button) => {
    button.addEventListener("click", () => button.closest("dialog").close());
  });
  document.querySelectorAll("dialog.kamar-dialog").forEach((dialog) => {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
  });

  kamarForm.addEventListener("submit", saveKamar);
  tableSearch.addEventListener("input", renderTable);
  anggotaSearch.addEventListener("input", renderAvailableStudents);
  mutasiSearch.addEventListener("input", renderMutationResults);
  mutasiDestination.addEventListener("change", () => {
    moveStudentButton.disabled = !mutasiDestination.value || state.moving;
    mutasiError.hidden = true;
  });
  moveStudentButton.addEventListener("click", moveStudent);

  tableBody.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const room = findRoom(button.dataset.kamarId);
    if (!room) return;
    if (button.dataset.action === "add-member") openAddMember(room.id);
    if (button.dataset.action === "choose-leader") openLeaderPicker(room.id);
    if (button.dataset.action === "detail") openRoomDetails(room.id);
    if (button.dataset.action === "edit") openKamarForm(room);
    if (button.dataset.action === "delete") deleteKamar(room);
  });

  anggotaResults.addEventListener("click", (event) => {
    const option = event.target.closest('[data-action="add-member-to-room"]');
    if (option) addMember(option.dataset.santriId, option);
  });

  ketuaResults.addEventListener("click", (event) => {
    const option = event.target.closest('[data-action="set-leader"]');
    if (option) chooseLeader(option.dataset.santriId, option);
  });

  detailMembers.addEventListener("click", (event) => {
    const button = event.target.closest('[data-action="remove-member"]');
    if (button) removeMember(button.dataset.kamarId, button.dataset.santriId, button);
  });

  mutasiResults.addEventListener("click", (event) => {
    const option = event.target.closest('[data-action="select-mutation-student"]');
    if (option) selectMutationStudent(option.dataset.santriId, option.dataset.kamarId);
  });

  initialize();
})();
