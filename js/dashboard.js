(() => {
  const supabase = window.portalSupabaseClient;
  const PAGE_SIZE = 1000;
  const STATUS_LABELS = ["Hadir", "Sakit", "Izin", "Alpa"];
  const ANNOUNCEMENT_ROLE_LABELS = {
    all: "Semua Role",
    admin_kepesantrenan: "Admin Kepesantrenan",
    admin_alquran: "Admin Al-Qur'an",
    penguji_alquran: "Penguji Al-Qur'an",
    admin_formal: "Admin Formal Pusat",
    operator_formal: "Operator Lembaga Formal",
    admin_diniyah: "Admin Diniyah Pusat",
    operator_diniyah: "Operator Lembaga Diniyah",
  };
  const SCHOOL_TYPES = {
    formal: { institutions: "formal_lembaga", students: "formal_siswa", attendance: "formal_absensi_siswa" },
    diniyah: { institutions: "diniyah_lembaga", students: "diniyah_siswa", attendance: "diniyah_absensi_siswa" },
  };
  const numberFormat = new Intl.NumberFormat("id-ID");
  let refreshPromise = null;
  let refreshQueued = false;
  let lastRefreshError = "";
  let refreshTimer = null;

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
  }

  function localDateValue() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  }

  async function loadRows(table, columns, filters = []) {
    const rows = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      let query = supabase.from(table).select(columns).range(offset, offset + PAGE_SIZE - 1);
      filters.forEach(({ column, operator, value }) => {
        query = query[operator](column, value);
      });
      const { data, error } = await query;
      if (error) throw error;
      rows.push(...(data || []));
      if (!data || data.length < PAGE_SIZE) return rows;
    }
  }

  async function loadCount(table) {
    const { count, error } = await supabase.from(table).select("*", { count: "exact", head: true });
    if (error) throw error;
    return count ?? 0;
  }

  async function loadSchoolStatistics(type, date, santriRowsPromise) {
    const tables = SCHOOL_TYPES[type];
    const [[institutions, memberships, attendance], santriRows] = await Promise.all([
      Promise.all([
        loadRows(tables.institutions, "id, nama_lembaga, jenjang"),
        loadRows(tables.students, "lembaga_id, santri_id"),
        loadRows(tables.attendance, "lembaga_id, status", [{ column: "tanggal", operator: "eq", value: date }]),
      ]),
      santriRowsPromise,
    ]);
    const activeSantriIds = new Set(santriRows
      .filter((student) => String(student.status || "").trim().toLocaleLowerCase("id") === "aktif")
      .map((student) => String(student.id_santri)));
    const studentsByInstitution = new Map();
    memberships.forEach((membership) => {
      const studentId = String(membership.santri_id || "");
      if (!activeSantriIds.has(studentId)) return;
      const institutionId = String(membership.lembaga_id);
      if (!studentsByInstitution.has(institutionId)) studentsByInstitution.set(institutionId, new Set());
      studentsByInstitution.get(institutionId).add(studentId);
    });

    const attendanceByInstitution = new Map();
    attendance.forEach((record) => {
      const institutionId = String(record.lembaga_id);
      const status = STATUS_LABELS.find((label) => label.toLocaleLowerCase("id") === String(record.status || "").trim().toLocaleLowerCase("id"));
      if (!status) return;
      if (!attendanceByInstitution.has(institutionId)) {
        attendanceByInstitution.set(institutionId, Object.fromEntries(STATUS_LABELS.map((label) => [label, 0])));
      }
      attendanceByInstitution.get(institutionId)[status] += 1;
    });

    return institutions.map((institution) => ({
      ...institution,
      studentCount: studentsByInstitution.get(String(institution.id))?.size || 0,
      attendance: attendanceByInstitution.get(String(institution.id))
        || Object.fromEntries(STATUS_LABELS.map((label) => [label, 0])),
    }));
  }

  async function loadAlquranStatistics(santriRowsPromise) {
    const [majlis, members, santriRows] = await Promise.all([
      loadRows("alquran_majlis", "id, nama_majlis, muallim_santri_id"),
      loadRows("alquran_anggota", "majlis_id, santri_id"),
      santriRowsPromise,
    ]);
    const memberCounts = new Map();
    members.forEach((member) => {
      const majlisId = String(member.majlis_id);
      memberCounts.set(majlisId, (memberCounts.get(majlisId) || 0) + 1);
    });
    const studentsById = new Map();
    santriRows.forEach((student) => {
      if (student.id !== null && student.id !== undefined) studentsById.set(String(student.id), student);
      if (student.id_santri !== null && student.id_santri !== undefined) {
        studentsById.set(String(student.id_santri), student);
      }
    });
    const assignedMajlis = majlis.filter((item) => item.muallim_santri_id !== null
      && item.muallim_santri_id !== undefined
      && String(item.muallim_santri_id).trim() !== "");
    const muallimGenderCounts = assignedMajlis.reduce((counts, item) => {
      const gender = String(studentsById.get(String(item.muallim_santri_id))?.gender || "")
        .trim()
        .toLocaleLowerCase("id");
      if (gender === "putra") counts.banin += 1;
      if (gender === "putri") counts.banat += 1;
      return counts;
    }, { banin: 0, banat: 0 });

    return {
      totalMembers: members.length,
      majlis: majlis
        .map((item) => ({
          ...item,
          memberCount: memberCounts.get(String(item.id)) || 0,
        }))
        .sort((first, second) => String(first.nama_majlis || "").localeCompare(String(second.nama_majlis || ""), "id")),
      muallim: {
        total: assignedMajlis.length,
        ...muallimGenderCounts,
      },
    };
  }

  function renderInstitutionList(type, institutions) {
    const container = document.querySelector(`[data-institution-list="${type}"]`);
    if (!institutions.length) {
      container.innerHTML = '<p class="statistics-empty">Belum ada data lembaga.</p>';
      return;
    }
    const maximum = Math.max(...institutions.map((institution) => institution.studentCount), 0);
    container.innerHTML = institutions.map((institution) => {
      const count = institution.studentCount;
      const progress = maximum ? Math.round((count / maximum) * 100) : 0;
      const attendance = institution.attendance || {};
      const attendanceTotal = STATUS_LABELS.reduce((sum, label) => sum + (attendance[label] || 0), 0);
      const attendanceRate = attendanceTotal
        ? Math.round(((attendance.Hadir || 0) / attendanceTotal) * 100)
        : null;
      const name = escapeHtml(institution.nama_lembaga || "Lembaga tanpa nama");
      const level = escapeHtml(institution.jenjang || "Jenjang belum diatur");
      const attendanceText = attendanceRate === null
        ? "Belum ada absensi hari ini"
        : `${attendanceRate}% hadir hari ini`;
      return `<article class="institution-stat-row">
        <div class="institution-stat-row-top">
          <div class="institution-stat-card-heading"><span class="institution-stat-icon" aria-hidden="true">${type === "formal" ? "F" : "D"}</span><span class="institution-stat-meta"><strong>${name}</strong><small>${level}</small></span></div>
          <div class="institution-stat-count"><strong>${numberFormat.format(count)}</strong><span>murid aktif</span></div>
        </div>
        <div class="student-progress" role="progressbar" aria-label="Jumlah murid ${name}" aria-valuemin="0" aria-valuemax="${Math.max(maximum, 1)}" aria-valuenow="${count}"><span style="width:${progress}%"></span></div>
        <div class="institution-attendance-indicator${attendanceRate === null ? " is-empty" : ""}"><span aria-hidden="true"></span>${attendanceText}</div>
      </article>`;
    }).join("");
  }

  function renderMajlisList(majlis) {
    const container = document.querySelector("[data-majlis-list]");
    if (!majlis.length) {
      container.innerHTML = '<p class="statistics-empty">Belum ada data majlis.</p>';
      return;
    }
    const maximum = Math.max(...majlis.map((item) => item.memberCount), 0);
    container.innerHTML = majlis.map((item) => {
      const name = escapeHtml(item.nama_majlis || "Majlis tanpa nama");
      const progress = maximum ? Math.round((item.memberCount / maximum) * 100) : 0;
      return `<article class="institution-stat-row">
        <div class="institution-stat-row-top">
          <div class="institution-stat-card-heading"><span class="institution-stat-icon" aria-hidden="true">Q</span><span class="institution-stat-meta"><strong>${name}</strong><small>Majlis Al-Qur'an</small></span></div>
          <div class="institution-stat-count"><strong>${numberFormat.format(item.memberCount)}</strong><span>anggota</span></div>
        </div>
        <div class="student-progress" role="progressbar" aria-label="Jumlah anggota ${name}" aria-valuemin="0" aria-valuemax="${Math.max(maximum, 1)}" aria-valuenow="${item.memberCount}"><span style="width:${progress}%"></span></div>
        <div class="institution-attendance-indicator is-untracked"><span aria-hidden="true"></span>Absensi harian tidak tersedia</div>
      </article>`;
    }).join("");
  }

  function renderAttendanceList(type, institutions) {
    const container = document.querySelector(`[data-attendance-list="${type}"]`);
    if (!institutions.length) {
      container.innerHTML = '<p class="statistics-empty">Belum ada data lembaga.</p>';
      return;
    }
    container.innerHTML = institutions.map((institution) => {
      const attendance = institution.attendance;
      const total = STATUS_LABELS.reduce((sum, label) => sum + attendance[label], 0);
      const percentage = total ? Math.round((attendance.Hadir / total) * 100) : 0;
      const name = escapeHtml(institution.nama_lembaga || "Lembaga tanpa nama");
      const breakdown = STATUS_LABELS.map((status) => (
        `<span class="attendance-status attendance-${status.toLocaleLowerCase("id")}"><small>${status}</small><strong>${numberFormat.format(attendance[status])}</strong></span>`
      )).join("");
      return `<article class="attendance-stat-row">
        <div class="attendance-stat-heading"><strong>${name}</strong><span>${percentage}% hadir</span></div>
        <div class="attendance-breakdown">${breakdown}</div>
      </article>`;
    }).join("");
  }

  function renderStatistics(counts, formal, diniyah, alquran, date) {
    document.querySelector('[data-counter="santri"]').textContent = numberFormat.format(counts.santri);
    document.querySelector('[data-counter="banin"]').textContent = numberFormat.format(counts.banin);
    document.querySelector('[data-counter="banat"]').textContent = numberFormat.format(counts.banat);
    document.querySelector('[data-counter="kamar"]').textContent = numberFormat.format(counts.kamar);
    document.querySelector('[data-counter="alquran"]').textContent = numberFormat.format(alquran.totalMembers);
    document.querySelector("[data-quran-muallim-total]").textContent = numberFormat.format(alquran.muallim.total);
    document.querySelector("[data-quran-muallim-banin]").textContent = numberFormat.format(alquran.muallim.banin);
    document.querySelector("[data-quran-muallim-banat]").textContent = numberFormat.format(alquran.muallim.banat);
    renderInstitutionList("formal", formal);
    renderInstitutionList("diniyah", diniyah);
    renderMajlisList(alquran.majlis);
    renderAttendanceList("formal", formal);
    renderAttendanceList("diniyah", diniyah);
    const today = new Date(`${date}T00:00:00`);
    const formattedDate = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric" }).format(today);
    document.querySelectorAll("[data-attendance-date]").forEach((element) => {
      element.textContent = formattedDate;
    });
  }

  async function loadAndRenderStatistics() {
    if (!supabase) throw new Error("Koneksi Supabase tidak tersedia.");
    const date = localDateValue();
    const santriRowsPromise = loadRows("santri", "id, id_santri, gender, status");
    const [santriRows, kamar, formal, diniyah, alquran] = await Promise.all([
      santriRowsPromise,
      loadCount("kamar_anggota"),
      loadSchoolStatistics("formal", date, santriRowsPromise),
      loadSchoolStatistics("diniyah", date, santriRowsPromise),
      loadAlquranStatistics(santriRowsPromise),
    ]);
    const genderCounts = santriRows.reduce((counts, student) => {
      const gender = String(student.gender || "").trim().toLocaleLowerCase("id");
      if (gender === "putra") counts.banin += 1;
      if (gender === "putri") counts.banat += 1;
      return counts;
    }, { banin: 0, banat: 0 });
    renderStatistics({
      santri: santriRows.length,
      kamar,
      ...genderCounts,
    }, formal, diniyah, alquran, date);
  }

  async function refreshStatistics() {
    if (refreshPromise) {
      refreshQueued = true;
      return refreshPromise;
    }
    refreshPromise = loadAndRenderStatistics()
      .then(() => {
        lastRefreshError = "";
      })
      .catch((error) => {
        console.error("Gagal memuat statistik dashboard", error);
        const message = error.message || "Terjadi kesalahan saat memuat statistik.";
        if (message !== lastRefreshError) {
          window.showToast?.("error", "Gagal memuat statistik dashboard", message);
          lastRefreshError = message;
        }
      })
      .finally(() => {
        refreshPromise = null;
        if (refreshQueued) {
          refreshQueued = false;
          scheduleRefresh();
        }
      });
    return refreshPromise;
  }

  function scheduleRefresh() {
    window.clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(() => refreshStatistics(), 250);
  }

  let announcementError = "";
  let announcementRefreshTimer = null;
  const announcementList = document.querySelector("[data-dashboard-announcements]");
  const announcementCount = document.querySelector("[data-dashboard-announcement-count]");

  function renderAnnouncements(items) {
    announcementCount.textContent = numberFormat.format(items.length);
    if (!items.length) {
      announcementList.innerHTML = '<p class="statistics-empty">Belum ada pengumuman aktif untuk role Anda.</p>';
      return;
    }

    announcementList.innerHTML = items.map((item) => {
      const categoryClass = item.kategori === "Penting"
        ? "important"
        : item.kategori === "Pengingat" ? "reminder" : "general";
      const targets = Array.isArray(item.target_roles) ? item.target_roles : [];
      const targetLabels = targets.includes("all")
        ? ["Semua Role"]
        : targets.map((role) => ANNOUNCEMENT_ROLE_LABELS[role] || role);
      const targetBadges = targetLabels
        .map((label) => `<span class="announcement-target-badge">${escapeHtml(label)}</span>`)
        .join("");
      const date = item.created_at ? new Date(item.created_at) : null;
      const formattedDate = date && !Number.isNaN(date.getTime())
        ? new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric" }).format(date)
        : "Tanggal tidak tersedia";
      return `<article class="announcement-board-item category-${categoryClass}">
        <div class="announcement-board-item-heading"><span class="announcement-category-badge category-${categoryClass}">${escapeHtml(item.kategori || "Info Umum")}</span><time datetime="${escapeHtml(item.created_at || "")}">${escapeHtml(formattedDate)}</time></div>
        <h3>${escapeHtml(item.judul || "Pengumuman")}</h3>
        <div class="announcement-board-message">${window.sanitizeAnnouncementHtml(item.isi || "")}</div>
        <div class="announcement-target-list">${targetBadges}</div>
      </article>`;
    }).join("");
  }

  async function refreshAnnouncements() {
    try {
      if (!supabase) throw new Error("Koneksi Supabase tidak tersedia.");
      const { data, error } = await supabase
        .from("pengumuman")
        .select("id, judul, isi, kategori, target_roles, created_at")
        .eq("aktif", true)
        .order("created_at", { ascending: false });
      if (error) throw error;

      const role = window.portalUserRole;
      const visibleAnnouncements = (data || []).filter((item) => {
        const targets = Array.isArray(item.target_roles) ? item.target_roles : [];
        return role === "superadmin" || targets.includes("all") || targets.includes(role);
      });
      renderAnnouncements(visibleAnnouncements);
      announcementError = "";
    } catch (error) {
      console.error("Gagal memuat papan pengumuman", error);
      announcementList.innerHTML = '<p class="statistics-empty">Pengumuman gagal dimuat. Silakan coba kembali beberapa saat lagi.</p>';
      if (error.message !== announcementError) {
        window.showToast?.("error", "Gagal memuat pengumuman", error.message);
        announcementError = error.message;
      }
    }
  }

  function scheduleAnnouncementRefresh() {
    window.clearTimeout(announcementRefreshTimer);
    announcementRefreshTimer = window.setTimeout(refreshAnnouncements, 250);
  }

  refreshStatistics();
  refreshAnnouncements();
  window.setInterval(refreshStatistics, 60000);
  window.setInterval(refreshAnnouncements, 60000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      scheduleRefresh();
      scheduleAnnouncementRefresh();
    }
  });

  const realtimeTables = [
    "santri",
    "kamar_anggota",
    "alquran_anggota",
    "alquran_majlis",
    "formal_lembaga",
    "formal_siswa",
    "formal_absensi_siswa",
    "diniyah_lembaga",
    "diniyah_siswa",
    "diniyah_absensi_siswa",
  ];
  if (supabase?.channel) {
    let warnedAboutRealtime = false;
    const channel = supabase.channel("dashboard-statistics");
    realtimeTables.forEach((table) => {
      channel.on("postgres_changes", { event: "*", schema: "public", table }, scheduleRefresh);
    });
    channel.on("postgres_changes", { event: "*", schema: "public", table: "pengumuman" }, scheduleAnnouncementRefresh);
    channel.subscribe((status, error) => {
      if ((status === "CHANNEL_ERROR" || status === "TIMED_OUT") && !warnedAboutRealtime) {
        console.warn("Pembaruan real-time dashboard tidak tersedia; statistik akan diperbarui secara berkala.", error);
        window.showToast?.("warning", "Pembaruan langsung tidak tersedia", "Statistik tetap diperbarui secara berkala.");
        warnedAboutRealtime = true;
      }
    });
  }
})();
