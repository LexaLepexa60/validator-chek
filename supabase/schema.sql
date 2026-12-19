-- =====================================================================
--  Учёт валидаторов — схема БД для Supabase (PostgreSQL)
--  Запуск: Supabase Dashboard → SQL Editor → New query → вставить → Run
--  Скрипт можно запускать повторно (идемпотентен).
-- =====================================================================

-- ---------- Таблицы ---------------------------------------------------

-- Валидаторы
create table if not exists public.validators (
  id               uuid primary key default gen_random_uuid(),
  serial_number    text not null,          -- серийный номер
  sam_number       text,                   -- номер SAM (САМ)
  pin_code         text,                   -- пин-код
  ip_address       text,                   -- IP-адрес
  phone_number     text,                   -- номер телефона
  sim_number       text,                   -- номер SIM-карты
  department       text,                   -- подразделение
  firmware_version text,                   -- версия прошивки
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint validators_serial_number_key unique (serial_number),
  constraint validators_serial_not_blank check (length(btrim(serial_number)) > 0)
);

-- Справочник видов ремонта
create table if not exists public.repair_types (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  created_at timestamptz not null default now(),
  constraint repair_types_name_not_blank check (length(btrim(name)) > 0)
);
-- Уникальность названия без учёта регистра
create unique index if not exists repair_types_name_lower_key
  on public.repair_types (lower(btrim(name)));

-- Лог ремонтов
create table if not exists public.repair_logs (
  id             uuid primary key default gen_random_uuid(),
  validator_id   uuid not null references public.validators(id)   on delete cascade,
  repair_type_id uuid not null references public.repair_types(id)  on delete restrict,
  repair_date    date not null default current_date,
  comment        text not null default '',
  created_by     uuid default auth.uid() references auth.users(id) on delete set null,
  created_at     timestamptz not null default now()
);
create index if not exists repair_logs_validator_idx   on public.repair_logs (validator_id, repair_date desc);
create index if not exists repair_logs_repair_type_idx on public.repair_logs (repair_type_id);

-- ---------- Автообновление updated_at --------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists validators_set_updated_at on public.validators;
create trigger validators_set_updated_at
  before update on public.validators
  for each row execute function public.set_updated_at();

-- ---------- Row Level Security ---------------------------------------

alter table public.validators   enable row level security;
alter table public.repair_types enable row level security;
alter table public.repair_logs  enable row level security;

-- Чистим старые политики (для повторного запуска)
drop policy if exists "validators_authenticated_all"   on public.validators;
drop policy if exists "repair_types_authenticated_all" on public.repair_types;
drop policy if exists "repair_logs_authenticated_all"  on public.repair_logs;

-- Доступ ТОЛЬКО для авторизованных пользователей.
-- Запросы с одним публичным anon-ключом (без входа) не увидят и не изменят ничего.
create policy "validators_authenticated_all" on public.validators
  for all to authenticated
  using      (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

create policy "repair_types_authenticated_all" on public.repair_types
  for all to authenticated
  using      (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

create policy "repair_logs_authenticated_all" on public.repair_logs
  for all to authenticated
  using      (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

-- Дополнительный пояс безопасности: роль anon не имеет прав на таблицы вообще
revoke all on public.validators   from anon;
revoke all on public.repair_types from anon;
revoke all on public.repair_logs  from anon;

grant select, insert, update, delete on public.validators   to authenticated;
grant select, insert, update, delete on public.repair_types to authenticated;
grant select, insert, update, delete on public.repair_logs  to authenticated;

-- ---------- Стартовые виды ремонта (можно удалить/изменить) ----------
-- Не персональные данные — только справочник. Новые виды создаются прямо из интерфейса.
insert into public.repair_types (name) values
  ('Замена платы'),
  ('Замена дисплея'),
  ('Замена SAM-модуля'),
  ('Замена SIM-держателя'),
  ('Обновление прошивки'),
  ('Чистка / профилактика')
on conflict do nothing;
