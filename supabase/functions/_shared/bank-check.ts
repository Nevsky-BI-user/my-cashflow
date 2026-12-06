// v237: звірка ручного рахунку з банком (accounts.bank_checked_at). Залишок, записаний під час звірки,
// уже містить усе, що сталося до дня звірки. Тому операція з датою до цього дня (за Києвом), внесена
// пізніше, у похідний залишок не входить; операція з датою дня звірки чи пізнішою входить, як і раніше.
// Порожнє поле: правило мовчить, числа ті самі, що до v237. Копії: index.html (CANONICAL BANK CHECK),
// scripts/budget_pool.py (bank_check_day, since_bank_check), SQL переказів (міграція 57).
export function bankCheckDay(a:any):string{
 if(!a||!a.bank_checked_at)return '';
 const t=Date.parse(a.bank_checked_at);
 return Number.isFinite(t)?new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Kyiv'}).format(t):'';
}
export function sinceBankCheck(day:string,t:any):boolean{
 return !day||String(t.date||t.created_at||'').slice(0,10)>=day;
}
