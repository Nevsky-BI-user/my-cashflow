// Свіжість ручного рахунку: скільки днів без операцій і звірок. Еталон правила: scripts/freshness_ref.py,
// вектори: spec/fixtures/freshness.json. Те саме правило в застосунку (accFreshness в index.html).
// Без імпортів і Deno: модуль читають і функції, і тести Node.

type Rec = Record<string, any>;
export type Freshness = { days: number; stale: boolean; nudge: boolean; lastDay: string };

const STALE_DAYS = 4;
const ACTIVE_WINDOW = 60;
const NUDGE_EVERY = 3;
const DAY = 86400000;

const kyivFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit' });
// День моменту за Києвом (YYYY-MM-DD)
const kyivDay = (ms: number): string => kyivFmt.format(new Date(ms));
// Мітка часу в мс; порожня чи нечитана: null
const msOf = (iso: unknown): number | null => {
  if (!iso) return null;
  const t = Date.parse(String(iso));
  return Number.isFinite(t) ? t : null;
};
const dayNum = (d: string) => Date.parse(d + 'T00:00:00Z') / DAY;

// Повертає {days, stale, nudge, lastDay} або null (рахунок Monobank, неактивний, жодного моменту дії)
export function accFreshness(account: Rec, txs: Rec[], today: string): Freshness | null {
  if (!account || account.mono_account_id || account.active === false) return null;
  const own = (txs || []).filter((x) => x && x.account_id != null && String(x.account_id) === String(account.id));
  const moments = [account.balance_updated_at, ...own.map((x) => x.created_at)].map(msOf).filter((t): t is number => t !== null);
  if (!moments.length) return null;
  const lastDay = kyivDay(Math.max(...moments));
  const days = Math.max(0, Math.round(dayNum(today) - dayNum(lastDay)));
  const floor = dayNum(today) - ACTIVE_WINDOW;
  const active = own.some((x) => {
    const t = msOf(x.created_at);
    return t !== null && dayNum(kyivDay(t)) >= floor;
  });
  const stale = days >= STALE_DAYS && active;
  return { days, stale, nudge: stale && (days - STALE_DAYS) % NUDGE_EVERY === 0, lastDay };
}

// Рахунки, про які сьогодні нагадати, у порядку sort_order (немає поля: порядок вибірки). Назва як є.
export function staleNudges(accounts: Rec[], txs: Rec[], today: string): { name: string; days: number }[] {
  const list = (accounts || []).map((a, i) => ({ a, i }));
  list.sort((x, y) => {
    const sx = Number.isFinite(Number(x.a?.sort_order)) && x.a?.sort_order != null ? Number(x.a.sort_order) : Infinity;
    const sy = Number.isFinite(Number(y.a?.sort_order)) && y.a?.sort_order != null ? Number(y.a.sort_order) : Infinity;
    return sx === sy ? x.i - y.i : sx < sy ? -1 : 1;
  });
  const out: { name: string; days: number }[] = [];
  for (const { a } of list) {
    const f = accFreshness(a, txs || [], today);
    if (f?.nudge) out.push({ name: a.name, days: f.days });
  }
  return out;
}
