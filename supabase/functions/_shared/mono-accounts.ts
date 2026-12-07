export const FAMILY_EMAILS = ['gotnewmess@gmail.com', 'kovtunenko.yulchik@gmail.com'];
export const allowedMonoOwner = (email: unknown) => typeof email === 'string' && FAMILY_EMAILS.includes(email.toLowerCase());
export function selectMonoAccount(cards: any[], linked: any[], last4?: string) {
  const uah = cards.filter(a => a?.id && a.currencyCode === 980);
  if (last4 != null && (typeof last4 !== 'string' || !/^\d{4}$/.test(last4))) throw new Error('invalid_card_last4');
  const matches = last4 ? uah.filter(a => (a.maskedPan || []).some((pan: string) => pan.endsWith(last4))) : uah.filter(a => linked.some(b => b.mono_account_id === a.id));
  if (!last4 && linked.some(a => a.mono_account_id) && !matches.length) throw new Error('unknown_account');
  const candidates = matches.length || last4 ? matches : uah;
  if (candidates.length !== 1) throw new Error(candidates.length ? 'ambiguous_account' : 'no_uah_account');
  return candidates[0];
}
export function monoBalancePatch(card: any) {
  if (!Number.isFinite(card.balance) || !Number.isFinite(card.creditLimit) || card.creditLimit < 0) throw new Error('invalid_mono_balance');
  return { mono_account_id: card.id, balance_updated_at: new Date().toISOString(), credit_limit: card.creditLimit / 100,
    balance: card.creditLimit > 0 ? Math.max(0, card.balance - card.creditLimit) / 100 : card.balance / 100,
    debt: card.creditLimit > 0 ? Math.max(0, card.creditLimit - card.balance) / 100 : 0 };
}
export function exactMonoAccount(accounts: any[], monoId: unknown) {
  if (typeof monoId !== 'string' || !monoId) return null;
  const matches = accounts.filter(a => a.bank === 'mono' && a.mono_account_id === monoId);
  return matches.length === 1 ? matches[0] : null;
}
export function registrationTarget(accounts: any[], owner: string, card: any, last4?: string) {
  const exact = accounts.filter(a => a.mono_account_id === card.id);
  if (exact.length) {
    if (exact.length !== 1 || exact[0].user_id !== owner || exact[0].bank !== 'mono') throw new Error('account_owner_conflict');
    return exact[0];
  }
  const manual = accounts.filter(a => a.user_id === owner && a.bank === 'mono' && !a.mono_account_id && last4 && a.card_last4 === last4);
  if (manual.length > 1) throw new Error('ambiguous_account');
  return manual[0] || null;
}
// Monobank мігрує рахунок на новий id: старий зникає з client-info, на ньому «Зарахування коштів в рамках міграції рахунку».
// Перепривʼязка лише однозначна: старого id у списку немає, а серед гривневих карток не ФОП рівно одна вільна
// (не привʼязана до жодного рахунку) з тим самим видом ліміту, що й у збереженого. Інакше null: не вгадуємо.
export function migratedMonoAccount(cards: any[], acc: any, linkedIds: string[]) {
  const uah = (cards || []).filter(a => a?.id && a.currencyCode === 980);
  if (!acc?.mono_account_id || uah.some(a => a.id === acc.mono_account_id)) return null;
  const credit = Number(acc.credit_limit) > 0;
  const same = uah.filter(a => !linkedIds.includes(a.id) && a.type !== 'fop' && (Number(a.creditLimit) > 0) === credit);
  return same.length === 1 ? same[0] : null;
}
// Технічна пара Monobank при міграції рахунку («Списання/Зарахування коштів в рамках міграції рахунку»): це перенос боргу
// зі старого рахунку на новий, а не витрата чи дохід; витрати, з яких склався борг, уже прийшли окремими операціями (12.11.2026)
export const isMonoMigrationEntry = (d: unknown) => typeof d === 'string' && /в\s+рамках\s+міграції\s+рахунку/i.test(d);
// Рядки transactions із виписки Monobank (той самий вигляд, що в mono-webhook і mono-backfill)
export function statementRows(items: any[], userId: string, accountId: number) {
  return (Array.isArray(items) ? items : []).filter((si: any) => si?.id && !isMonoMigrationEntry(si.description)).map((si: any) => ({
    user_id: userId, amount: Math.abs(si.amount) / 100, type: si.amount < 0 ? 'expense' : 'income',
    description: si.description || null, source: 'mono', source_id: String(si.id), mcc: si.mcc || null,
    date: new Date(si.time * 1000).toISOString().split('T')[0], account_id: accountId,
  }));
}
// Назва нового рахунку за типом картки, який повертає сам Monobank; власник перейменує у формі рахунку
const MONO_TYPE_NAME: Record<string, string> = {
  black: 'Чорна', white: 'Біла', platinum: 'Platinum', iron: 'Iron', yellow: 'Дитяча', eAid: 'єПідтримка', madeInUkraine: 'Зроблено в Україні',
};
export const monoCardName = (card: any) => 'Monobank' + (MONO_TYPE_NAME[card?.type] ? ' ' + MONO_TYPE_NAME[card.type] : '');
// Тип картки, як його повертає Monobank (accounts[].type); той самий перелік, що в check міграції 59.
// Колір картки в застосунку йде від типу (рішення власника 07.12.2026). Тип береться лише з банку:
// невідомий чи відсутній дає null, з назви рахунку не виводиться
export const MONO_TYPES = ['black', 'white', 'platinum', 'iron', 'fop', 'yellow', 'eAid', 'madeInUkraine'];
export const monoCardType = (card: any): string | null => typeof card?.type === 'string' && MONO_TYPES.includes(card.type) ? card.type : null;
// Останні 4 цифри лише коли всі маски картки мають один і той самий кінець
export function monoCardLast4(card: any): string | null {
  const s = [...new Set((card?.maskedPan || []).map((p: string) => String(p).slice(-4)).filter((v: string) => /^\d{4}$/.test(v)))];
  return s.length === 1 ? s[0] as string : null;
}
// Картки Monobank, яких ще немає серед рахунків (07.12.2026, власник: «підтягни всі»): лише гривневі, без ФОП
// (як у migratedMonoAccount). Валютні рахунки і банки не додаються: рушій бюджету рахує залишки в гривні.
export function unlinkedMonoCards(cards: any[], linkedIds: string[]) {
  return (cards || []).filter(a => a?.id && a.currencyCode === 980 && a.type !== 'fop' && !linkedIds.includes(a.id));
}
// Рядок нового рахунку: той самий вигляд, що створює mono-register, плюс назва за типом і номер картки.
// Власник (owner) лишається порожнім. Історія за 31 день дотягується пізніше (mono_history_since).
export function newMonoAccountRow(card: any, userId: string, sortOrder: number, nowMs: number) {
  return { ...monoBalancePatch(card), user_id: userId, name: monoCardName(card), bank: 'mono', kind: card.creditLimit > 0 ? 'credit' : 'debit',
    currency: 'UAH', color: '#111827', active: true, sort_order: sortOrder, card_last4: monoCardLast4(card), mono_type: monoCardType(card),
    mono_history_since: new Date(nowMs - 31 * 86400_000).toISOString() };
}
