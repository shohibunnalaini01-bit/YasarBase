(() => {
  const REGIONS_API_URL = "https://www.emsifa.com/api-wilayah-indonesia/api";
  const form = document.querySelector("#record-form");
  const fieldsContainer = document.querySelector("#form-fields");
  const profileDialog = document.querySelector("#santri-profile-dialog");
  const profileIdentityFields = document.querySelector("#profile-identity-fields");
  const profileEducationCards = document.querySelector("#profile-education-cards");
  const supabase = window.portalSupabaseClient;
  const requestVersions = new WeakMap();

  function appendProfileField(container, labelText, valueText) {
    const row = document.createElement("div");
    row.className = "santri-profile-field";
    const label = document.createElement("dt");
    label.textContent = labelText;
    const separator = document.createElement("span");
    separator.className = "santri-profile-separator";
    separator.textContent = ":";
    const value = document.createElement("dd");
    value.textContent = String(valueText ?? "").trim() || "—";
    row.append(label, separator, value);
    container.append(row);
  }

  function appendProfileCard(title, entries) {
    const card = document.createElement("article");
    card.className = "santri-profile-card";
    const heading = document.createElement("h3");
    heading.textContent = title;
    const details = document.createElement("dl");
    details.className = "santri-profile-card-fields";
    entries.forEach(([label, value]) => appendProfileField(details, label, value));
    card.append(heading, details);
    profileEducationCards.append(card);
    return card;
  }

  async function fetchProfileRows(table, filters, orderBy) {
    if (!supabase) throw new Error("Koneksi Supabase tidak tersedia.");
    let query = supabase.from(table).select("*");
    Object.entries(filters).forEach(([key, value]) => {
      query = query.eq(key, value);
    });
    if (orderBy) query = query.order(orderBy, { ascending: false });
    const { data, error } = await query.limit(1);
    if (error) throw error;
    return data?.[0] || null;
  }

  async function fetchRelatedRow(table, id) {
    if (id === null || id === undefined || id === "") return null;
    return fetchProfileRows(table, { id });
  }

  function setProfileCardError(card, error) {
    const details = card.querySelector(".santri-profile-card-fields");
    const message = document.createElement("p");
    message.className = "santri-profile-load-error";
    message.textContent = `Gagal memuat data: ${error.message}`;
    details.replaceChildren(message);
  }

  async function loadProfileCard(title, loadEntries, emptyText) {
    const card = appendProfileCard(title, [["Status", "Memuat data..."]]);
    try {
      const entries = await loadEntries();
      const details = card.querySelector(".santri-profile-card-fields");
      details.replaceChildren();
      if (!entries) {
        const message = document.createElement("p");
        message.className = "santri-profile-empty";
        message.textContent = emptyText;
        details.append(message);
        return;
      }
      if (!entries.length) {
        const message = document.createElement("p");
        message.className = "santri-profile-empty";
        message.textContent = "Belum ada data";
        details.append(message);
        return;
      }
      entries.forEach(([label, value]) => appendProfileField(details, label, value));
    } catch (error) {
      setProfileCardError(card, error);
    }
  }

  async function loadRoomProfile(studentId) {
    const membership = await fetchProfileRows("kamar_anggota", { santri_id: studentId });
    if (!membership) return null;
    const room = await fetchRelatedRow("kamar", membership.kamar_id);
    if (!room) return [];
    return [["Nama kamar", room.nama_kamar], ["Kode kamar", room.kode_kamar]];
  }

  async function loadLeadershipProfile(studentId) {
    const assignment = await fetchProfileRows("pengurus", { santri_id: studentId });
    if (!assignment) return null;
    const position = await fetchRelatedRow("jabatan", assignment.jabatan_id);
    if (!position) return [];
    return [
      ["Nama jabatan", position.nama_jabatan],
      ["Divisi", position.divisi || position.nama_divisi || assignment.divisi],
    ];
  }

  async function loadQuranProfile(studentId) {
    const membership = await fetchProfileRows("alquran_anggota", { santri_id: studentId });
    if (!membership) return null;
    const majlis = await fetchRelatedRow("alquran_majlis", membership.majlis_id);
    if (!majlis) return [];
    const [muallim, exam] = await Promise.all([
      fetchRelatedRow("santri", majlis.muallim_santri_id),
      fetchProfileRows("alquran_ujian", { santri_id: studentId }, "tanggal_ujian"),
    ]);
    const scores = exam
      ? [exam.nilai_kelancaran, exam.nilai_tajwid, exam.nilai_fashahah]
        .filter((score) => score !== null && score !== undefined && score !== "")
        .map(Number)
        .filter(Number.isFinite)
      : [];
    const average = scores.length
      ? (scores.reduce((total, score) => total + score, 0) / scores.length).toFixed(2)
      : "—";
    return [
      ["Nama majlis", majlis.nama_majlis],
      ["Muallim", muallim?.nama],
      ["Rata-rata ujian terakhir", average],
      ["Status ujian terakhir", exam?.status_ujian],
      ["Tanggal ujian terakhir", exam?.tanggal_ujian],
    ];
  }

  async function loadSchoolProfile(table, studentId) {
    const enrollment = await fetchProfileRows(table, { santri_id: studentId });
    if (!enrollment) return null;
    const institutionTable = table === "formal_siswa" ? "formal_lembaga" : "diniyah_lembaga";
    const classTable = table === "formal_siswa" ? "formal_rombel" : "diniyah_rombel";
    const [institution, classroom] = await Promise.all([
      fetchRelatedRow(institutionTable, enrollment.lembaga_id),
      fetchRelatedRow(classTable, enrollment.rombel_id),
    ]);
    if (!institution && !classroom) return [];
    return [
      ["Nama lembaga", institution?.nama_lembaga],
      ["Jenjang", institution?.jenjang],
      ["Rombel / kelas", classroom?.nama_kelas],
    ];
  }

  async function openSantriProfile(record) {
    const nameParts = String(record.nama || "").trim().split(/\s+/).filter(Boolean);
    document.querySelector("#santri-profile-title").textContent = record.nama || "Nama Santri";
    document.querySelector("#profile-avatar").textContent =
      nameParts.slice(0, 2).map((part) => Array.from(part)[0] || "").join("").toLocaleUpperCase("id") || "—";
    document.querySelector("#profile-id").textContent = `ID Santri ${record.id_santri || "—"}`;
    const status = record.status === "Boyong / Alumni" ? "Alumni" : record.status;
    document.querySelector("#profile-status").textContent = status || "Status —";
    profileIdentityFields.replaceChildren();
    [
      ["ID Santri", record.id_santri],
      ["NIK", record.nik || record.NIK],
      ["Nama lengkap", record.nama],
      ["Jenis kelamin", record.gender],
      ["Tempat / tanggal lahir", [record.tempat_lahir, record.tanggal_lahir].filter(Boolean).join(" / ")],
      ["Alamat lengkap", record.alamat || [record.detail_alamat, record.desa, record.kecamatan, record.kabupaten, record.provinsi].filter(Boolean).join(", ")],
      ["Nama wali", record.nama_wali],
      ["No. HP wali", record.no_hp_wali],
      ["Tahun masuk", record.tahun_masuk],
      ["Status", status],
    ].forEach(([label, value]) => appendProfileField(profileIdentityFields, label, value));

    profileEducationCards.replaceChildren();
    profileDialog.querySelector('[data-profile-tab="identity"]').click();
    profileDialog.showModal();
    await Promise.all([
      loadProfileCard("Kamar Asrama", () => loadRoomProfile(record.id), "Belum terdaftar di Kamar Asrama"),
      loadProfileCard("Kepengurusan", () => loadLeadershipProfile(record.id), "Belum terdaftar di Kepengurusan"),
      loadProfileCard("Program Al-Qur'an", () => loadQuranProfile(record.id), "Belum terdaftar di Program Al-Qur'an"),
      loadProfileCard("Sekolah Formal", () => loadSchoolProfile("formal_siswa", record.id), "Belum terdaftar di Sekolah Formal"),
      loadProfileCard("Sekolah Diniyah", () => loadSchoolProfile("diniyah_siswa", record.id), "Belum terdaftar di Sekolah Diniyah"),
    ]);
  }

  function getField(name) {
    return form.querySelector(`[name="${name}"]`);
  }

  function setPlaceholder(select, label) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = label;
    select.replaceChildren(option);
  }

  function clearSelect(select, label) {
    requestVersions.set(select, (requestVersions.get(select) || 0) + 1);
    setPlaceholder(select, label);
    select.disabled = true;
  }

  async function loadOptions(select, url, label, selectedName = "") {
    const requestVersion = (requestVersions.get(select) || 0) + 1;
    requestVersions.set(select, requestVersion);
    setPlaceholder(select, "Memuat...");
    select.disabled = true;

    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Layanan wilayah merespons dengan status ${response.status}.`);
      const regions = await response.json();
      if (!Array.isArray(regions)) throw new TypeError("Format data wilayah tidak sesuai.");
      if (requestVersions.get(select) !== requestVersion) return null;

      setPlaceholder(select, label);
      regions.forEach((region) => {
        const option = document.createElement("option");
        option.value = region.name;
        option.textContent = region.name;
        option.dataset.regionId = region.id;
        select.append(option);
      });

      select.disabled = false;
      if (selectedName) select.value = selectedName;
      return select.selectedOptions[0]?.dataset.regionId || null;
    } catch (error) {
      if (requestVersions.get(select) !== requestVersion) return null;
      setPlaceholder(select, "Gagal memuat; tutup lalu buka kembali form");
      throw error;
    }
  }

  function showRegionError(error) {
    window.showToast("error", "Gagal memuat wilayah", error.message);
  }

  async function initializeAddressFields() {
    const province = getField("provinsi");
    const regency = getField("kabupaten");
    const district = getField("kecamatan");
    const village = getField("desa");
    if (!province || !regency || !district || !village) return;

    clearSelect(regency, "Pilih kabupaten/kota");
    clearSelect(district, "Pilih kecamatan");
    clearSelect(village, "Pilih desa/kelurahan");

    try {
      const provinceId = await loadOptions(
        province,
        `${REGIONS_API_URL}/provinces.json`,
        "Pilih provinsi",
        province.dataset.initialValue,
      );
      if (!provinceId) return;

      const regencyId = await loadOptions(
        regency,
        `${REGIONS_API_URL}/regencies/${provinceId}.json`,
        "Pilih kabupaten/kota",
        regency.dataset.initialValue,
      );
      if (!regencyId) return;

      const districtId = await loadOptions(
        district,
        `${REGIONS_API_URL}/districts/${regencyId}.json`,
        "Pilih kecamatan",
        district.dataset.initialValue,
      );
      if (!districtId) return;

      await loadOptions(
        village,
        `${REGIONS_API_URL}/villages/${districtId}.json`,
        "Pilih desa/kelurahan",
        village.dataset.initialValue,
      );
    } catch (error) {
      showRegionError(error);
    }
  }

  form.addEventListener("change", (event) => {
    const select = event.target;
    if (!(select instanceof HTMLSelectElement)) return;
    const regionId = select.selectedOptions[0]?.dataset.regionId;
    if (select.name === "provinsi") {
      const regency = getField("kabupaten");
      const district = getField("kecamatan");
      const village = getField("desa");
      clearSelect(regency, "Pilih kabupaten/kota");
      clearSelect(district, "Pilih kecamatan");
      clearSelect(village, "Pilih desa/kelurahan");
      if (regionId) {
        loadOptions(regency, `${REGIONS_API_URL}/regencies/${regionId}.json`, "Pilih kabupaten/kota")
          .catch(showRegionError);
      }
    } else if (select.name === "kabupaten") {
      const district = getField("kecamatan");
      const village = getField("desa");
      clearSelect(district, "Pilih kecamatan");
      clearSelect(village, "Pilih desa/kelurahan");
      if (regionId) {
        loadOptions(district, `${REGIONS_API_URL}/districts/${regionId}.json`, "Pilih kecamatan")
          .catch(showRegionError);
      }
    } else if (select.name === "kecamatan") {
      const village = getField("desa");
      clearSelect(village, "Pilih desa/kelurahan");
      if (regionId) {
        loadOptions(village, `${REGIONS_API_URL}/villages/${regionId}.json`, "Pilih desa/kelurahan")
          .catch(showRegionError);
      }
    }
  });

  profileDialog.addEventListener("click", (event) => {
    const tab = event.target.closest("[data-profile-tab]");
    if (tab) {
      const selectedTab = tab.dataset.profileTab;
      profileDialog.querySelectorAll("[data-profile-tab]").forEach((button) => {
        const selected = button === tab;
        button.classList.toggle("is-active", selected);
        button.setAttribute("aria-selected", String(selected));
      });
      profileDialog.querySelectorAll(".santri-profile-panel").forEach((panel) => {
        panel.hidden = panel.id !== `profile-panel-${selectedTab}`;
      });
    }
    if (event.target.closest("[data-profile-close]")) profileDialog.close();
  });

  form.addEventListener("submit", () => {
    const address = getField("alamat");
    if (!address) return;
    address.value = ["detail_alamat", "desa", "kecamatan", "kabupaten", "provinsi"]
      .map((fieldName) => getField(fieldName)?.value.trim())
      .filter(Boolean)
      .join(", ");
  }, true);

  new MutationObserver(() => {
    if (getField("provinsi")) initializeAddressFields();
  }).observe(fieldsContainer, { childList: true });

  window.initPortalCrud({
    key: "santri",
    supabaseTable: "santri",
    recordIdKey: "id_santri",
    orderBy: "id_santri",
    orderAscending: true,
    autoCode: {
      field: "id_santri",
      digits: 3,
      prefix: (values) => {
        const year = String(values.tahun_masuk || "2026").replace(/\D/g, "");
        return `AN-${year ? year.slice(-2).padStart(2, "0") : "26"}`;
      },
      watchField: "tahun_masuk",
    },
    title: "Data Santri",
    itemLabel: "Santri",
    group: "MASTER",
    canMutate: window.portalUserRole === "superadmin",
    canAdd: window.portalUserRole === "superadmin",
    canEdit: ["superadmin", "admin_kepesantrenan"].includes(window.portalUserRole),
    canDelete: window.portalUserRole === "superadmin",
    showDetailAction: true,
    onDetail: openSantriProfile,
    readOnlyMessage: "Hanya Superadmin yang dapat menambah, mengubah, atau menghapus data santri.",
    columns: [
      { key: "id_santri", label: "ID Santri" },
      { key: "nama", label: "Nama santri" },
      { key: "gender", label: "Jenis kelamin" },
      { key: "tempat_lahir", label: "Tempat lahir" },
      { key: "tanggal_lahir", label: "Tanggal lahir" },
      { key: "provinsi", label: "Provinsi" },
      { key: "kabupaten", label: "Kabupaten/Kota" },
      { key: "kecamatan", label: "Kecamatan" },
      { key: "desa", label: "Desa/Kelurahan" },
      { key: "detail_alamat", label: "Detail alamat" },
      {
        key: "alamat",
        label: "Alamat",
        combineKeys: ["detail_alamat", "desa", "kecamatan", "kabupaten", "provinsi"],
      },
      { key: "nama_wali", label: "Nama wali" },
      { key: "no_hp_wali", label: "No. HP wali" },
      { key: "tahun_masuk", label: "Tahun masuk" },
      { key: "status", label: "Status" },
    ],
    tableColumns: [
      { key: "id_santri", label: "ID Santri", id: true },
      { key: "nama", label: "Nama lengkap" },
      { key: "gender", label: "J/K", badge: "gender" },
      { key: "tempat_lahir", label: "Tempat lahir" },
      { key: "tanggal_lahir", label: "Tanggal lahir" },
      {
        key: "alamat",
        label: "Alamat",
        formatValue: (record) => [
          record.desa && `Desa ${record.desa}`,
          record.kecamatan && `Kec. ${record.kecamatan}`,
          record.kabupaten && `Kab. ${record.kabupaten}`,
        ].filter(Boolean).join(", ") || record.alamat,
      },
      { key: "nama_wali", label: "Nama wali" },
      { key: "tahun_masuk", label: "Tahun masuk" },
      { key: "status", label: "Status", badge: "status", displayMap: { "Boyong / Alumni": "Alumni" } },
    ],
    fields: [
      { key: "id_santri", label: "ID Santri", placeholder: "Contoh: AN-26001" },
      { key: "nama", label: "Nama lengkap", placeholder: "Nama santri" },
      {
        key: "gender",
        label: "Jenis kelamin",
        type: "select",
        placeholder: "Pilih jenis kelamin",
        options: ["Putra", "Putri"],
      },
      { key: "tempat_lahir", label: "Tempat lahir", placeholder: "Kota tempat lahir" },
      { key: "tanggal_lahir", label: "Tanggal lahir", type: "date" },
      { key: "provinsi", label: "Provinsi", type: "select", placeholder: "Pilih provinsi", options: [] },
      { key: "kabupaten", label: "Kabupaten/Kota", type: "select", placeholder: "Pilih kabupaten/kota", options: [] },
      { key: "kecamatan", label: "Kecamatan", type: "select", placeholder: "Pilih kecamatan", options: [] },
      { key: "desa", label: "Desa/Kelurahan", type: "select", placeholder: "Pilih desa/kelurahan", options: [] },
      { key: "detail_alamat", label: "Dusun / RT / RW / Nama Jalan", placeholder: "Detail alamat" },
      { key: "alamat", type: "hidden", required: false },
      { key: "nama_wali", label: "Nama wali", placeholder: "Nama orang tua/wali" },
      { key: "no_hp_wali", label: "No. HP wali", type: "tel", placeholder: "Contoh: 081234567890" },
      { key: "tahun_masuk", label: "Tahun masuk", placeholder: "Contoh: 2026", value: String(new Date().getFullYear()) },
      {
        key: "status",
        label: "Status",
        type: "select",
        placeholder: "Pilih status",
        options: ["Aktif", "Cuti", "Boyong / Alumni"],
      },
    ],
    records: [],
  });
})();
