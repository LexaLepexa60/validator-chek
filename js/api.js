// Слой работы с Supabase: авторизация и CRUD. Весь обмен — по HTTPS через официальный клиент.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY, LOGIN_EMAIL_DOMAIN } from './config.js';

export const isConfigured =
  /^https:\/\/.+\..+/.test(SUPABASE_URL) &&
  !SUPABASE_URL.includes('YOUR-') &&
  !!SUPABASE_ANON_KEY &&
  !SUPABASE_ANON_KEY.includes('YOUR-');

const supabase = isConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    })
  : null;

// ---------- Утилиты ----------

export const loginToEmail = (login) => `${login.trim().toLowerCase()}@${LOGIN_EMAIL_DOMAIN}`;
export const emailToLogin = (email = '') => email.replace(new RegExp(`@${LOGIN_EMAIL_DOMAIN.replace('.', '\\.')}$`, 'i'), '');

function fail(error) {
  if (!error) return;
  if (error.code === '23505') {
    throw new Error('Такая запись уже существует (значение должно быть уникальным).');
  }
  if (error.code === '42501') {
    throw new Error('Нет прав доступа. Войдите заново.');
  }
  throw new Error(error.message || 'Ошибка запроса к базе данных');
}

// Supabase отдаёт максимум 1000 строк за запрос — выбираем страницами.
async function fetchAll(buildQuery) {
  const PAGE = 1000;
  let from = 0;
  const out = [];
  for (;;) {
    const { data, error } = await buildQuery().range(from, from + PAGE - 1);
    fail(error);
    out.push(...data);
    if (data.length < PAGE) break;
    from += PAGE;
  }
  return out;
}

// ---------- Авторизация ----------

export async function signIn(login, password) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: loginToEmail(login),
    password,
  });
  if (error) {
    if (/invalid login credentials/i.test(error.message)) throw new Error('Неверное имя пользователя или пароль');
    throw new Error(error.message);
  }
  return data.session;
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw new Error(error.message);
}

export function onAuthChange(cb) {
  return supabase.auth.onAuthStateChange((event, session) => cb(event, session));
}

// ---------- Валидаторы ----------

export const listValidators = () =>
  fetchAll(() => supabase.from('validators').select('*').order('serial_number', { ascending: true }));

export async function createValidator(values) {
  const { data, error } = await supabase.from('validators').insert(values).select().single();
  fail(error);
  return data;
}

export async function updateValidator(id, values) {
  const { data, error } = await supabase.from('validators').update(values).eq('id', id).select().single();
  fail(error);
  return data;
}

export async function deleteValidator(id) {
  const { error } = await supabase.from('validators').delete().eq('id', id);
  fail(error);
}

// ---------- Справочник видов ремонта ----------

export const listRepairTypes = () =>
  fetchAll(() => supabase.from('repair_types').select('*').order('name', { ascending: true }));

export async function createRepairType(name) {
  const { data, error } = await supabase.from('repair_types').insert({ name }).select().single();
  if (error && error.code === '23505') {
    // Такой вид уже есть (возможно, добавлен другим пользователем) — берём существующий.
    const { data: existing, error: e2 } = await supabase
      .from('repair_types')
      .select('*')
      .ilike('name', name.replace(/[%_\\]/g, '\\$&'))
      .limit(1)
      .maybeSingle();
    fail(e2);
    if (existing) return existing;
  }
  fail(error);
  return data;
}

// ---------- Лог ремонтов ----------

export const listRepairLogs = () =>
  fetchAll(() =>
    supabase
      .from('repair_logs')
      .select('*')
      .order('repair_date', { ascending: false })
      .order('created_at', { ascending: false })
  );

export async function createRepairLog(values) {
  const { data, error } = await supabase.from('repair_logs').insert(values).select().single();
  fail(error);
  return data;
}

export async function deleteRepairLog(id) {
  const { error } = await supabase.from('repair_logs').delete().eq('id', id);
  fail(error);
}
