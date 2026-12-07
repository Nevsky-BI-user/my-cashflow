-- 58: усі картки Monobank стають рахунками (07.12.2026, власник: «підтягни всі», «підтягни історію за 31 день»).
-- accounts.mono_history_since: з якого моменту дотягнути виписку картки, яку mono-refresh щойно додав рахунком.
-- Порожнє поле: історію вже імпортовано (або картку привʼязано вручну). Одна виписка на токен за запуск
-- (ліміт Monobank), тож кілька нових карток дотягуються по черзі наступними запусками cron чи застосунку.
alter table public.accounts add column if not exists mono_history_since timestamptz;
comment on column public.accounts.mono_history_since is 'Нова картка Monobank: виписку з цього моменту ще не імпортовано; null коли імпортовано';
