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
  const CHART_PALETTE = ["#2563eb", "#16a34a", "#7c3aed", "#f59e0b", "#ec4899", "#06b6d4", "#ef4444", "#8b5cf6"];
  let distributionChart = null;
  let comparisonChart = null;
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

  function indexStudentsById(students) {
    const index = new Map();
    students.forEach((student) => {
      [student.id, student.id_santri].forEach((identifier) => {
        if (identifier !== null && identifier !== undefined && String(identifier).trim()) {
          index.set(String(identifier), student);
        }
      });
    });
    return index;
  }

  function studentProfilesForIds(identifiers, studentsById) {
    return identifiers
      .map((identifier) => studentsById.get(String(identifier)))
      .filter(Boolean)
      .map((student) => ({ name: student.nama || "", gender: student.gender || "" }));
  }

  function renderAvatarStack(profiles, total, label) {
    const uniqueProfiles = [...new Map(profiles
      .filter((profile) => String(profile.name || "").trim())
      .map((profile) => [String(profile.name).trim().toLocaleLowerCase("id"), profile])).values()];
    const visibleProfiles = uniqueProfiles.slice(0, 4);
    const remaining = Math.max(total - visibleProfiles.length, 0);
    const avatarMarkup = visibleProfiles.map((profile) => {
      const name = String(profile.name).trim();
      const initials = name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toLocaleUpperCase("id");
      return `<span class="avatar-initial" title="${escapeHtml(name)}" aria-hidden="true">${escapeHtml(initials)}</span>`;
    }).join("");
    const moreMarkup = remaining
      ? `<span class="avatar-extra" aria-hidden="true">+${numberFormat.format(remaining)}</span>`
      : "";
    const description = total
      ? `${numberFormat.format(total)} ${label}${remaining ? `, ${numberFormat.format(remaining)} lainnya` : ""}`
      : `Belum ada ${label}`;
    return `<div class="avatar-stack" role="img" aria-label="${escapeHtml(description)}">${avatarMarkup}${moreMarkup}</div><span class="avatar-caption">${escapeHtml(label)}</span>`;
  }

  function genderSegments(profiles, total) {
    const banin = profiles.filter((profile) => String(profile.gender || "").trim().toLocaleLowerCase("id") === "putra").length;
    const banat = profiles.filter((profile) => String(profile.gender || "").trim().toLocaleLowerCase("id") === "putri").length;
    return [
      { label: "Banin", value: banin },
      { label: "Banat", value: banat },
      { label: "Lainnya", value: Math.max(total - banin - banat, 0) },
    ];
  }

  function renderSummaryDetails(key, profiles, total, avatarLabel) {
    const metrics = document.querySelector(`[data-summary-metrics="${key}"]`);
    const segmentedBar = document.querySelector(`[data-summary-segments="${key}"]`);
    const avatarRow = document.querySelector(`[data-summary-avatars="${key}"]`);
    const segments = genderSegments(profiles, total);
    metrics.innerHTML = segments.map((segment) => {
      const percentage = total ? Math.round((segment.value / total) * 100) : 0;
      return `<span class="summary-progress-metric"><strong>${percentage}%</strong><small>${escapeHtml(segment.label)}</small><b>${numberFormat.format(segment.value)}</b></span>`;
    }).join("");
    segmentedBar.innerHTML = segments.map((segment) => {
      const percentage = total ? (segment.value / total) * 100 : 0;
      return `<span class="summary-segment summary-segment-${segment.label.toLocaleLowerCase("id")}" style="width:${percentage}%" title="${escapeHtml(segment.label)}: ${numberFormat.format(segment.value)}"></span>`;
    }).join("");
    segmentedBar.setAttribute("aria-label", segments
      .map((segment) => `${segment.label}: ${numberFormat.format(segment.value)}`)
      .join(", "));
    avatarRow.innerHTML = renderAvatarStack(profiles, total, avatarLabel);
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
    const studentsById = indexStudentsById(santriRows);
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
      members: studentProfilesForIds(studentsByInstitution.get(String(institution.id)) || [], studentsById),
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
    const studentsById = indexStudentsById(santriRows);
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

    const membersByMajlis = new Map();
    members.forEach((member) => {
      const majlisId = String(member.majlis_id);
      if (!membersByMajlis.has(majlisId)) membersByMajlis.set(majlisId, []);
      membersByMajlis.get(majlisId).push(member.santri_id);
    });

    return {
      totalMembers: members.length,
      memberProfiles: studentProfilesForIds(members.map((member) => member.santri_id), studentsById),
      majlis: majlis
        .map((item) => ({
          ...item,
          memberCount: memberCounts.get(String(item.id)) || 0,
          members: studentProfilesForIds(membersByMajlis.get(String(item.id)) || [], studentsById),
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
      const attendance = institution.attendance || {};
      const attendanceTotal = STATUS_LABELS.reduce((sum, label) => sum + (attendance[label] || 0), 0);
      const attendanceRate = attendanceTotal
        ? Math.round(((attendance.Hadir || 0) / attendanceTotal) * 100)
        : null;
      const name = escapeHtml(institution.nama_lembaga || "Lembaga tanpa nama");
      const level = escapeHtml(institution.jenjang || "Jenjang belum diatur");
      const progress = attendanceRate === null
        ? (maximum ? Math.round((count / maximum) * 100) : 0)
        : attendanceRate;
      const progressLabel = attendanceRate === null ? "Jumlah murid relatif" : "Kehadiran hari ini";
      const progressText = attendanceRate === null ? `${progress}%` : `${progress}% hadir`;
      return `<article class="institution-stat-row">
        <div class="institution-stat-row-main">
          <div class="institution-stat-card-heading"><span class="institution-stat-icon" aria-hidden="true">${type === "formal" ? "F" : "D"}</span><span class="institution-stat-meta"><small>${level}</small><strong>${name}</strong></span></div>
          <div class="institution-stat-count"><strong>${numberFormat.format(count)}</strong><span>murid aktif</span></div>
        </div>
        <div class="program-card-footer">
          <div class="program-card-progress-heading"><span>${progressLabel}</span><strong>${progressText}</strong></div>
          <div class="student-progress" role="progressbar" aria-label="${progressLabel} ${name}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}"><span style="width:${progress}%"></span></div>
          <div class="institution-avatar-row">${renderAvatarStack(institution.members || [], count, "santri")}</div>
        </div>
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
        <div class="institution-stat-row-main">
          <div class="institution-stat-card-heading"><span class="institution-stat-icon" aria-hidden="true">Q</span><span class="institution-stat-meta"><small>Majlis Al-Qur'an</small><strong>${name}</strong></span></div>
          <div class="institution-stat-count"><strong>${numberFormat.format(item.memberCount)}</strong><span>anggota</span></div>
        </div>
        <div class="program-card-footer">
          <div class="program-card-progress-heading"><span>Jumlah anggota relatif</span><strong>${progress}%</strong></div>
          <div class="student-progress" role="progressbar" aria-label="Jumlah anggota ${name}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}"><span style="width:${progress}%"></span></div>
          <div class="institution-avatar-row">${renderAvatarStack(item.members || [], item.memberCount, "santri")}</div>
        </div>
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

  const centerTextPlugin = {
    id: "centerText",
    afterDraw(chart, _args, options) {
      if (!options || !options.text) return;
      const { ctx, chartArea } = chart;
      if (!chartArea) return;
      const centerX = (chartArea.left + chartArea.right) / 2;
      const centerY = (chartArea.top + chartArea.bottom) / 2;
      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = options.color || "#18323c";
      ctx.font = `800 ${options.size || 30}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(options.text, centerX, centerY - (options.subtext ? 10 : 0));
      if (options.subtext) {
        ctx.fillStyle = options.subColor || "#64748b";
        ctx.font = `600 ${options.subSize || 12}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillText(options.subtext, centerX, centerY + 18);
      }
      ctx.restore();
    },
  };

  function renderCharts(counts, formal, diniyah, alquran) {
    if (typeof window.Chart === "undefined") return;
    const distributionCanvas = document.getElementById("distributionChart");
    const comparisonCanvas = document.getElementById("comparisonChart");
    if (!distributionCanvas || !comparisonCanvas) return;

    const formalTotal = formal.reduce((sum, item) => sum + (item.studentCount || 0), 0);
    const diniyahTotal = diniyah.reduce((sum, item) => sum + (item.studentCount || 0), 0);
    const distributionLabels = ["Santri Banin", "Santri Banat", "Murid Formal", "Murid Diniyah", "Anggota Al-Qur'an"];
    const distributionValues = [counts.banin, counts.banat, formalTotal, diniyahTotal, alquran.totalMembers];

    if (distributionChart) distributionChart.destroy();
    distributionChart = new window.Chart(distributionCanvas, {
      type: "doughnut",
      data: {
        labels: distributionLabels,
        datasets: [{
          data: distributionValues,
          backgroundColor: CHART_PALETTE,
          borderColor: "#ffffff",
          borderWidth: 3,
          hoverOffset: 10,
          hoverBorderColor: "#ffffff",
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "68%",
        plugins: {
          legend: {
            position: "right",
            labels: { usePointStyle: true, pointStyle: "circle", padding: 14, boxWidth: 9, font: { size: 12, weight: "600" }, color: "#475569" },
          },
          centerText: { text: numberFormat.format(counts.santri), subtext: "Total Santri", size: 30, subSize: 12 },
          tooltip: {
            callbacks: { label: (context) => ` ${context.label}: ${numberFormat.format(context.parsed)}` },
          },
        },
      },
      plugins: [centerTextPlugin],
    });

    const barLabels = [
      ...formal.map((item) => item.nama_lembaga || "Lembaga"),
      ...diniyah.map((item) => item.nama_lembaga || "Lembaga"),
      ...alquran.majlis.map((item) => item.nama_majlis || "Majlis"),
    ];
    const barValues = [
      ...formal.map((item) => item.studentCount || 0),
      ...diniyah.map((item) => item.studentCount || 0),
      ...alquran.majlis.map((item) => item.memberCount || 0),
    ];
    const BAR_GRADIENTS = [
      ["#10b981", "#047857"],
      ["#38bdf8", "#1d4ed8"],
      ["#fbbf24", "#b45309"],
      ["#a78bfa", "#6d28d9"],
      ["#f472b6", "#be185d"],
    ];
    const barGradient = (context) => {
      const pair = BAR_GRADIENTS[context.dataIndex % BAR_GRADIENTS.length];
      const { ctx, chartArea } = context.chart;
      if (!chartArea) return pair[0];
      const gradient = ctx.createLinearGradient(0, chartArea.bottom, 0, chartArea.top);
      gradient.addColorStop(0, pair[0]);
      gradient.addColorStop(1, pair[1]);
      return gradient;
    };

    if (comparisonChart) comparisonChart.destroy();
    comparisonChart = new window.Chart(comparisonCanvas, {
      type: "bar",
      data: {
        labels: barLabels,
        datasets: [{
          data: barValues,
          backgroundColor: barGradient,
          borderColor: barGradient,
          borderWidth: 0,
          borderRadius: 8,
          maxBarThickness: 46,
          hoverBackgroundColor: barGradient,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: { label: (context) => ` ${numberFormat.format(context.parsed)} murid/anggota` },
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: "#475569", font: { size: 11, weight: "600" }, maxRotation: 45, minRotation: 0, autoSkip: false } },
          y: { beginAtZero: true, grid: { color: "#eef2f5" }, ticks: { color: "#94a3b8", font: { size: 11 }, precision: 0 } },
        },
      },
    });
  }

  function renderStatistics(counts, formal, diniyah, alquran, date, santriProfiles, kamarProfiles) {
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
    renderSummaryDetails("santri", santriProfiles, counts.santri, "santri");
    renderSummaryDetails("kamar", kamarProfiles, counts.kamar, "santri");
    renderSummaryDetails("alquran", alquran.memberProfiles, alquran.totalMembers, "santri");
    renderAttendanceList("formal", formal);
    renderAttendanceList("diniyah", diniyah);
    renderCharts(counts, formal, diniyah, alquran);
    const today = new Date(`${date}T00:00:00`);
    const formattedDate = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric" }).format(today);
    document.querySelectorAll("[data-attendance-date]").forEach((element) => {
      element.textContent = formattedDate;
    });
  }

  async function loadAndRenderStatistics() {
    if (!supabase) throw new Error("Koneksi Supabase tidak tersedia.");
    const date = localDateValue();
    const santriRowsPromise = loadRows("santri", "id, id_santri, nama, gender, status");
    const [santriRows, kamarMembers, formal, diniyah, alquran] = await Promise.all([
      santriRowsPromise,
      loadRows("kamar_anggota", "santri_id"),
      loadSchoolStatistics("formal", date, santriRowsPromise),
      loadSchoolStatistics("diniyah", date, santriRowsPromise),
      loadAlquranStatistics(santriRowsPromise),
    ]);
    const santriProfiles = santriRows.map((student) => ({
      name: student.nama || "",
      gender: student.gender || "",
    }));
    const kamarProfiles = studentProfilesForIds(kamarMembers.map((member) => member.santri_id), indexStudentsById(santriRows));
    const genderCounts = santriRows.reduce((counts, student) => {
      const gender = String(student.gender || "").trim().toLocaleLowerCase("id");
      if (gender === "putra") counts.banin += 1;
      if (gender === "putri") counts.banat += 1;
      return counts;
    }, { banin: 0, banat: 0 });
    renderStatistics({
      santri: santriRows.length,
      kamar: kamarMembers.length,
      ...genderCounts,
    }, formal, diniyah, alquran, date, santriProfiles, kamarProfiles);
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
