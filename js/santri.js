(() => {
  const REGIONS_API_URL = "https://www.emsifa.com/api-wilayah-indonesia/api";
  const form = document.querySelector("#record-form");
  const fieldsContainer = document.querySelector("#form-fields");
  const requestVersions = new WeakMap();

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
      { key: "alamat", label: "Alamat" },
      { key: "nama_wali", label: "Nama wali" },
      { key: "no_hp_wali", label: "No. HP wali" },
      { key: "tahun_masuk", label: "Tahun masuk" },
      { key: "status", label: "Status", badge: "status" },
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
