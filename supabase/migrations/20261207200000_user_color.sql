-- 60: власний колір картки рахунку (07.12.2026, власник: картки фарбуються за типом Monobank, власний колір картки за бажанням).
-- accounts.user_color: колір, обраний у застосунку (аркуш рахунку, ряд «Колір»); null означає «Як у банку»
-- (колір банку чи типу Monobank). Лише #rrggbb. Старе accounts.color лишається як є і для карток не читається. Скрипт повторюваний.
alter table public.accounts add column if not exists user_color text;
alter table public.accounts drop constraint if exists accounts_user_color_check;
alter table public.accounts add constraint accounts_user_color_check
  check (user_color is null or user_color ~ '^#[0-9a-fA-F]{6}$');
comment on column public.accounts.user_color is 'Власний колір картки #rrggbb, обраний у застосунку; null: колір банку чи типу Monobank';
