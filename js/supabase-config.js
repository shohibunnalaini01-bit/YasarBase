window.PORTAL_SUPABASE_CONFIG = Object.freeze({
  url: "https://xzbmhaqrcuhkpdbxdgxb.supabase.co",
  anonKey: "sb_publishable_P7SfPCwGf3jgAGzH6FAjyA_8QAej3pU",
});

if (!window.supabase?.createClient) {
  throw new Error("Supabase SDK belum dimuat. Muat SDK Supabase sebelum js/supabase-config.js.");
}

window.portalSupabaseClient = window.supabase.createClient(
  window.PORTAL_SUPABASE_CONFIG.url,
  window.PORTAL_SUPABASE_CONFIG.anonKey,
);
