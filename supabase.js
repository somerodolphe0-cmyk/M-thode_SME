const SUPABASE_URL = "https://ednbghubjpmnxwuezdan.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_CAJxZ43_wqraVmooOtE5Ig_C93p9YuU";

const supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_ANON_KEY
);

window.SME_DB = {
  client: supabaseClient,
  url: SUPABASE_URL
};
