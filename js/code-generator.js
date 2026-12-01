(() => {
  const PAGE_SIZE = 1000;

  window.generateSequentialCode = async function generateSequentialCode({
    table,
    column,
    prefix,
    digits,
    filters = {},
  }) {
    const supabase = window.portalSupabaseClient;
    if (!supabase) throw new Error("Koneksi Supabase tidak tersedia.");
    if (!table || !column || !prefix || !Number.isInteger(digits) || digits < 1) {
      throw new TypeError("Konfigurasi pembuat kode otomatis tidak valid.");
    }

    let highest = 0;
    for (let offset = 0; ; offset += PAGE_SIZE) {
      let query = supabase.from(table)
        .select(column)
        .like(column, `${prefix}%`);
      Object.entries(filters).forEach(([filterColumn, value]) => {
        if (value !== null && value !== undefined && value !== "") {
          query = query.eq(filterColumn, value);
        }
      });

      const { data, error } = await query.range(offset, offset + PAGE_SIZE - 1);
      if (error) throw error;

      (data || []).forEach((row) => {
        const code = String(row[column] || "");
        if (!code.startsWith(prefix)) return;
        const suffix = code.slice(prefix.length);
        if (!/^\d+$/.test(suffix)) return;
        highest = Math.max(highest, Number(suffix));
      });

      if (!data || data.length < PAGE_SIZE) break;
    }

    return `${prefix}${String(highest + 1).padStart(digits, "0")}`;
  };
})();
