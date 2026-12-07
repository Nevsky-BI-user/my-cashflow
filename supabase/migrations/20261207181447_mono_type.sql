-- 59: тип картки Monobank на рахунку (07.12.2026, власник: картки фарбуються за типом Monobank, власний колір картки за бажанням).
-- accounts.mono_type: accounts[].type з client-info, як його повертає банк. Пише mono-refresh: нова картка одразу,
-- привʼязана тим самим оновленням балансу, коли поле порожнє чи інше. Невідомий чи відсутній тип лишає null.
-- Перелік той самий, що MONO_TYPES у supabase/functions/_shared/mono-accounts.ts. Скрипт повторюваний.
alter table public.accounts add column if not exists mono_type text;
alter table public.accounts drop constraint if exists accounts_mono_type_check;
alter table public.accounts add constraint accounts_mono_type_check
  check (mono_type is null or mono_type in ('black', 'white', 'platinum', 'iron', 'fop', 'yellow', 'eAid', 'madeInUkraine'));
comment on column public.accounts.mono_type is 'Тип картки Monobank з client-info (black, white, platinum, iron, fop, yellow, eAid, madeInUkraine); null коли банк типу не дав';
