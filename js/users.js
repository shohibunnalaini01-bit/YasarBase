(() => {
  if (window.portalUserRole !== "superadmin") {
    window.location.replace("../dashboard.html");
    return;
  }

  const sessionUserId = window.portalUserSession?.id;
  const roleLabels = {
    admin: "Superadmin",
    superadmin: "Superadmin",
    admin_kepesantrenan: "Admin Kepesantrenan",
    admin_formal: "Admin Sekolah Formal",
    admin_diniyah: "Admin Sekolah Diniyah Pusat",
    admin_alquran: "Admin Al-Qur'an",
  };

  window.initPortalCrud({
    key: "users",
    supabaseTable: "users",
    recordIdKey: "id",
    selectColumns: "id, username, nama, role, created_at",
    returnColumns: "id, username, nama, role, created_at",
    orderBy: "created_at",
    title: "Manajemen Pengguna",
    itemLabel: "Pengguna",
    group: "PENGATURAN",
    filterRecord: (record) => record.role !== "penguji_alquran",
    normalizeRecord: (record) => (
      String(record.username || "").trim().toLocaleLowerCase("id") === "arfat" || record.role === "admin"
        ? { ...record, role: "superadmin" }
        : record
    ),
    searchExcludeKeys: ["password"],
    preventDelete: (record) => (
      String(record.id) === String(sessionUserId)
        ? "Akun yang sedang digunakan tidak dapat dihapus."
        : ""
    ),
    columns: [
      { key: "nama", label: "Nama lengkap" },
      { key: "username", label: "Username" },
      { key: "role", label: "Role" },
    ],
    tableColumns: [
      { key: "id", label: "ID Pengguna", id: true },
      { key: "nama", label: "Nama lengkap" },
      { key: "username", label: "Username" },
      { key: "role", label: "Role", displayMap: roleLabels },
    ],
    fields: [
      { key: "nama", label: "Nama lengkap", placeholder: "Nama pengguna" },
      { key: "username", label: "Username", placeholder: "Username unik" },
      {
        key: "password",
        label: "Password",
        type: "password",
        requiredOnEdit: false,
        placeholder: "Kosongkan jika tidak ingin mengganti password",
      },
      {
        key: "role",
        label: "Role",
        type: "select",
        placeholder: "Pilih role",
        valueMap: { admin: "superadmin" },
        displayMap: roleLabels,
        options: [
          { value: "superadmin", label: "Superadmin" },
          { value: "admin_kepesantrenan", label: "Admin Kepesantrenan" },
          { value: "admin_formal", label: "Admin Sekolah Formal" },
          { value: "admin_diniyah", label: "Admin Sekolah Diniyah Pusat" },
          { value: "admin_alquran", label: "Admin Al-Qur'an" },
        ],
      },
    ],
    records: [],
  });
})();
