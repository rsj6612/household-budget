import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const supabasePublicKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY)?.trim();

export const supabaseConfigError = Boolean(supabaseUrl) !== Boolean(supabasePublicKey)
    ? 'Supabase 설정이 일부 누락되었습니다. VITE_SUPABASE_URL과 VITE_SUPABASE_PUBLISHABLE_KEY(또는 기존 VITE_SUPABASE_ANON_KEY)를 함께 설정하거나 둘 다 비워 두세요.'
    : '';

export const supabase = supabaseUrl && supabasePublicKey
    ? createClient(supabaseUrl, supabasePublicKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
    : null;
