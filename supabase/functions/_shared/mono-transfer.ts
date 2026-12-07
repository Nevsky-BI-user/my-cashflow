// Переказ між власними картками Monobank (07.12.2026, власник обрав «автоматично як переказ»).
// Дві операції Monobank одного власника на різних його картках: протилежний тип, та сама сума, та сама дата.
// Пара лише однозначна: рівно одна зустрічна операція і жодної такої ж на рахунку самої операції; інакше нічого.
// Зшиває та сама функція БД, що й ручна кнопка «Переказ» (mark_transaction_transfer), тож правила ті самі.
export type MonoTx = { id: number; user_id: string; account_id: number; type: string; amount: number; date: string };

export async function pairMonoTransfer(sb: any, tx: MonoTx, newId: () => string = () => crypto.randomUUID()): Promise<boolean> {
  if (!tx?.id || tx.account_id == null || (tx.type !== 'income' && tx.type !== 'expense') || !(Number(tx.amount) > 0)) return false;
  const { data: own, error: ownErr } = await sb.from('accounts').select('id').eq('user_id', tx.user_id).eq('bank', 'mono').not('mono_account_id', 'is', null);
  if (ownErr) { console.error('mono-transfer: accounts lookup failed', ownErr.message); return false; }
  const ids = (own || []).map((a: any) => a.id);
  if (!ids.includes(tx.account_id) || ids.length < 2) return false;
  const opposite = tx.type === 'income' ? 'expense' : 'income';
  const { data: rows, error } = await sb.from('transactions').select('id,account_id,type')
    .in('account_id', ids).eq('amount', tx.amount).eq('date', tx.date).eq('source', 'mono')
    .is('transfer_id', null).is('fixed_id', null).is('credit_id', null);
  if (error) { console.error('mono-transfer: lookup failed', error.message); return false; }
  const list = rows || [];
  const mates = list.filter((r: any) => r.type === opposite && r.account_id !== tx.account_id);
  const twins = list.filter((r: any) => r.type === tx.type && r.account_id === tx.account_id && r.id !== tx.id);
  if (mates.length !== 1 || twins.length || !list.some((r: any) => r.id === tx.id)) return false;
  const { error: rpcErr } = await sb.rpc('mark_transaction_transfer', { p_request_id: newId(), p_transaction_id: tx.id, p_other_account_id: mates[0].account_id, p_actor_id: tx.user_id });
  if (rpcErr) { console.error('mono-transfer: pair failed', rpcErr.message); return false; }
  return true;
}
