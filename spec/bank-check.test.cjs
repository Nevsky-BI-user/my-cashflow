// v237: звірка ручного рахунку з банком (accounts.bank_checked_at).
// Операція входить у похідний залишок, якщо внесена після мітки балансу і, коли рахунок звіряли,
// датована не раніше дня звірки за Києвом. Порожнє поле: числа ті самі, що до v237.
// Три реалізації (TS, вбудована копія в index.html, Python-еталон) мають збігатися.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const mod=f=>import(pathToFileURL(path.join(root,'supabase/functions/_shared',f)).href);
const block=n=>{const a=html.split('/* CANONICAL '+n+' */');assert.equal(a.length,2,'блок '+n);return a[1].split('/* END CANONICAL '+n+' */')[0];};
const embedded=()=>new Function(block('BANK CHECK')+block('MONTHLY SETTINGS')+block('MONTHLY PERIOD BUDGET')+block('FINANCE PROJECTION')+';return financeProjection')();
const python=cases=>{const r=spawnSync(path.join(root,'.venv','Scripts','python.exe'),['scripts/budget_pool.py','--finance'],{cwd:root,input:JSON.stringify(cases),encoding:'utf8',maxBuffer:64*1024*1024,env:{...process.env,PYTHONUTF8:'1'}});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);};

const ASOF='2026-12-10',OPT={asof:ASOF,through:ASOF};
const salary={rate:0,advance_day:21,salary_day:6,split_day:15,advance_amount:51000,salary_amount:51000};
const CHECK='2026-12-05T10:00:00Z'; // звірка 05.12 о 12:00 за Києвом
const tx=(id,account_id,type,amount,date,created_at)=>({id,account_id,type,amount,date,created_at,source:'manual'});
const data=(accounts,transactions)=>({accounts,salary,fixed:[],credits:[],categories:[],transactions});
const debit=extra=>({id:1,name:'Ощадбанк',kind:'debit',balance:1000,debt:0,balance_updated_at:CHECK,...extra});
const credit=extra=>({id:2,name:'ПриватБанк',kind:'credit',balance:0,debt:5000,credit_limit:30000,debt_month:'2026-11-01',balance_updated_at:CHECK,...extra});
const acc=(pr,id)=>pr.snapshot.accounts.find(a=>String(a.id)===String(id));

test('bankCheckDay: день звірки за Києвом, порожнє й нечитане поле дають порожній день',async()=>{
 const {bankCheckDay,sinceBankCheck}=await mod('bank-check.ts');
 assert.equal(bankCheckDay({bank_checked_at:'2026-12-04T21:59:59Z'}),'2026-12-04');
 assert.equal(bankCheckDay({bank_checked_at:'2026-12-04T22:00:00+00:00'}),'2026-12-05');
 assert.equal(bankCheckDay({bank_checked_at:'2026-07-01T20:59:59Z'}),'2026-07-01');
 assert.equal(bankCheckDay({bank_checked_at:'2026-07-01T21:00:00Z'}),'2026-07-02');
 for(const a of [null,{},{bank_checked_at:null},{bank_checked_at:''},{bank_checked_at:'не дата'}])assert.equal(bankCheckDay(a),'');
 assert.equal(sinceBankCheck('',{date:'2000-01-01'}),true);
 assert.equal(sinceBankCheck('2026-12-05',{date:'2026-12-04'}),false);
 assert.equal(sinceBankCheck('2026-12-05',{date:'2026-12-05'}),true);
 assert.equal(sinceBankCheck('2026-12-05',{created_at:'2026-12-06T08:00:00Z'}),true,'без дати береться день внесення');
});

test('вбудований блок CANONICAL BANK CHECK дослівно збігається з _shared/bank-check.ts',async()=>{
 const m=await mod('bank-check.ts'),norm=s=>s.replaceAll('\r','').trim();
 assert.equal(norm(block('BANK CHECK')),norm(m.bankCheckDay.toString()+'\n'+m.sinceBankCheck.toString()));
});

test('порядки дій на дебетовому рахунку: операції і звірка, звірка і досилання, операція в день звірки',async()=>{
 const {financeProjection,deriveAccounts}=await mod('budget.ts');
 const before=tx(1,1,'expense',70,'2026-12-04','2026-12-04T09:00:00Z');        // внесена до звірки
 const sameDayBefore=tx(2,1,'expense',30,'2026-12-05','2026-12-05T09:00:00Z');  // день звірки, внесена до неї
 const late=tx(3,1,'expense',200,'2026-12-03','2026-12-06T08:00:00Z');          // досилання: дата до дня звірки
 const lateIncome=tx(4,1,'income',500,'2026-12-01','2026-12-06T08:05:00Z');     // досланий дохід із минулою датою
 const sameDayAfter=tx(5,1,'expense',40,'2026-12-05','2026-12-05T15:00:00Z');   // день звірки, внесена після неї
 const fresh=tx(6,1,'expense',60,'2026-12-07','2026-12-07T10:00:00Z');          // після звірки
 const all=[before,sameDayBefore,late,lateIncome,sameDayAfter,fresh];
 const shown=(a,list)=>{const d=deriveAccounts([a],list)[0].balance,p=acc(financeProjection(data([a],list),OPT),1).balance;assert.equal(p,d,'проєкція = deriveAccounts');return d;};
 // 1. операції внесені до звірки: залишок рівно той, що записали з банку
 assert.equal(shown(debit({bank_checked_at:CHECK}),[before,sameDayBefore]),1000);
 // 2. звірка, потім досилання з минулою датою: залишок не змінюється
 assert.equal(shown(debit({bank_checked_at:CHECK}),[before,sameDayBefore,late,lateIncome]),1000);
 // 3. операція дня звірки, внесена після звірки, рахується (якщо банк її вже врахував, залишок треба звірити ще раз)
 assert.equal(shown(debit({bank_checked_at:CHECK}),[sameDayAfter]),960);
 // 4. усе разом: рахуються лише операція дня звірки після неї і нова
 assert.equal(shown(debit({bank_checked_at:CHECK}),all),900);
 // без звірки (поле порожнє чи відсутнє): правило до v237, досилання рахується
 assert.equal(shown(debit({bank_checked_at:null}),all),1000-200+500-40-60);
 assert.equal(shown(debit(),all),1200);
});

test('«Звірити» після звірки з банком не скасовує день звірки',async()=>{
 const {deriveAccounts}=await mod('budget.ts');
 // звірка 05.12 (1000), витрата 07.12 (60), 08.12 «Звірити» згорнуло похідний залишок у збережений: 940, мітка 08.12
 const folded=debit({balance:940,balance_updated_at:'2026-12-08T09:00:00Z',bank_checked_at:CHECK});
 const lateAfterCheck=tx(7,1,'expense',25,'2026-12-06','2026-12-09T08:00:00Z'); // забута витрата після дня звірки: рахується
 const lateBeforeCheck=tx(8,1,'expense',90,'2026-12-02','2026-12-09T08:01:00Z'); // до дня звірки: банк уже врахував
 assert.equal(deriveAccounts([folded],[lateAfterCheck,lateBeforeCheck])[0].balance,915);
});

test('кредитний рахунок: досилання до дня звірки не змінює борг, власні і кошики боргу',async()=>{
 const {financeProjection,deriveAccounts}=await mod('budget.ts');
 const late=[tx(1,2,'expense',700,'2026-11-28','2026-12-06T08:00:00Z'),tx(2,2,'income',300,'2026-12-02','2026-12-06T08:01:00Z')];
 const fresh=[tx(3,2,'expense',400,'2026-12-06','2026-12-06T09:00:00Z'),tx(4,2,'income',1000,'2026-12-07','2026-12-07T09:00:00Z')];
 const checked=credit({bank_checked_at:CHECK});
 const base=deriveAccounts([checked],[])[0],quiet=deriveAccounts([checked],late)[0];
 assert.deepEqual([quiet.balance,quiet.debt,quiet.debt_months],[base.balance,base.debt,base.debt_months]);
 const moved=deriveAccounts([checked],[...late,...fresh])[0],only=deriveAccounts([checked],fresh)[0];
 assert.deepEqual([moved.balance,moved.debt,moved.debt_months],[only.balance,only.debt,only.debt_months]);
 assert.equal(moved.debt,4400);
 const a=acc(financeProjection(data([checked],[...late,...fresh]),OPT),2),b=acc(financeProjection(data([checked],fresh),OPT),2);
 assert.deepEqual([a.balanceCents,a.debtCents],[b.balanceCents,b.debtCents]);assert.equal(a.debtCents,440000);
 // без звірки ті самі досилання рахуються: борг інший
 assert.notEqual(deriveAccounts([credit()],[...late,...fresh])[0].debt,moved.debt);
});

// детермінований генератор: зима, тож день за Києвом у перевірці рахується як UTC+2 без Intl
const rng=seed=>()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
const kyivWinterDay=iso=>new Date(Date.parse(iso)+2*3600e3).toISOString().slice(0,10);
function generate(n,seed){
 const r=rng(seed),iso=ms=>new Date(ms).toISOString().replace('.000Z','Z'),base=Date.parse('2026-11-28T06:00:00Z'),cases=[];
 const moment=days=>iso(base+Math.floor(r()*days*86400)*1000);
 const nearMidnight=()=>iso(Date.UTC(2026,11,1+Math.floor(r()*6),21,59,0)+Math.floor(r()*120)*1000);
 for(let i=0;i<n;i++){
  const accounts=[];
  for(const [id,kind] of [[1,'debit'],[2,'credit'],[3,'cash'],[4,'credit']]){
   const stamp=r()<0.2?nearMidnight():moment(9),mode=r();
   const a={id,name:'Рахунок '+id,kind,active:true,balance:Math.round(r()*500000)/100*(kind==='credit'&&r()<0.6?0:1),debt:kind==='credit'?Math.round(r()*900000)/100:0,balance_updated_at:stamp};
   if(kind==='credit'){a.credit_limit=30000;if(r()<0.5)a.debt_month='2026-1'+(r()<0.5?'0':'1')+'-01';}
   if(id===4)a.mono_account_id='mono-4';
   // без звірки; звірка в момент мітки; звірка раніше мітки (потім було «Звірити»); звірка біля півночі
   if(mode<0.25){if(r()<0.5)a.bank_checked_at=null;}else if(mode<0.6)a.bank_checked_at=stamp;else if(mode<0.85)a.bank_checked_at=iso(Date.parse(stamp)-Math.floor(r()*3*86400)*1000);else a.bank_checked_at=nearMidnight();
   accounts.push(a);
  }
  const transactions=[],m=Math.floor(r()*14);
  for(let k=0;k<m;k++){
   const created=r()<0.15?nearMidnight():moment(12),back=r()<0.45?0:Math.floor(r()*7);
   const date=new Date(Date.parse(kyivWinterDay(created)+'T00:00:00Z')-back*864e5).toISOString().slice(0,10);
   transactions.push(tx('t'+i+'-'+k,r()<0.9?1+Math.floor(r()*4):null,r()<0.3?'income':'expense',Math.round(r()*300000)/100,date,created));
  }
  cases.push({data:data(accounts,transactions),options:OPT});
 }
 return cases;
}

test('TS, вбудована копія і Python-еталон дають однакову проєкцію на 300 згенерованих наборах зі звірками',async()=>{
 const {financeProjection,deriveAccounts}=await mod('budget.ts'),inline=embedded(),cases=generate(300,20261206);
 const ts=cases.map(c=>JSON.parse(JSON.stringify(financeProjection(c.data,c.options)))),py=python(cases);
 let excluded=0,counted=0;
 cases.forEach((c,i)=>{
  assert.deepEqual(JSON.parse(JSON.stringify(inline(c.data,c.options))),ts[i],'вбудована копія, набір '+i);
  assert.deepEqual(py[i].snapshot,ts[i].snapshot,'Python, набір '+i);
  assert.deepEqual(py[i],ts[i],'Python, уся проєкція, набір '+i);
  const derived=deriveAccounts(c.data.accounts,c.data.transactions);
  for(const a of c.data.accounts){
   const p=acc(ts[i],a.id),d=derived.find(x=>x.id===a.id);
   assert.equal(p.balanceCents,Math.round(d.balance*100),'deriveAccounts і проєкція, власні, набір '+i+' рахунок '+a.id);
   assert.equal(p.debtCents,Math.round(d.debt*100),'deriveAccounts і проєкція, борг, набір '+i+' рахунок '+a.id);
   if(a.kind==='credit'||a.mono_account_id)continue;
   // незалежний підрахунок правила для дебетових і готівки
   const day=a.bank_checked_at?kyivWinterDay(a.bank_checked_at):'';let cents=Math.round(a.balance*100);
   for(const t of c.data.transactions){if(t.account_id!==a.id||!(Date.parse(t.created_at)>Date.parse(a.balance_updated_at)))continue;
    if(day&&t.date<day){excluded++;continue;}counted++;cents+=(t.type==='income'?1:-1)*Math.round(t.amount*100);}
   assert.equal(p.balanceCents,cents,'незалежний підрахунок, набір '+i+' рахунок '+a.id);
  }
 });
 // вибірка має зачепити обидві гілки правила
 assert.ok(excluded>=40,'виключених досилань у вибірці: '+excluded);assert.ok(counted>=200,'врахованих операцій у вибірці: '+counted);
});

test('порожнє bank_checked_at нічого не змінює: проєкція дослівно та сама, що без поля',async()=>{
 const {financeProjection}=await mod('budget.ts');
 for(const c of generate(120,7)){
  const strip=JSON.parse(JSON.stringify(c.data));for(const a of strip.accounts)delete a.bank_checked_at;
  const nulls=JSON.parse(JSON.stringify(strip));for(const a of nulls.accounts)a.bank_checked_at=null;
  // у відповіді рахунок несе власні поля: саме поле звірки з порівняння прибираємо, решта має збігтися дослівно
  const out=d=>JSON.parse(JSON.stringify(financeProjection(d,c.options),(k,v)=>k==='bank_checked_at'?undefined:v));
  assert.deepEqual(out(nulls),out(strip));
 }
});

// погашення кредитки переказом: частка, що гасить борг, рахується тим самим правилом (actualCardRepayment у двох місцях рушія)
function withRepayments(cases,seed){
 const r=rng(seed);
 return cases.map((c,i)=>{const d=JSON.parse(JSON.stringify(c.data)),n=1+Math.floor(r()*2);
  for(let k=0;k<n;k++){const created=new Date(Date.parse('2026-12-01T08:00:00Z')+Math.floor(r()*9*86400)*1000).toISOString().replace('.000Z','Z'),date=kyivWinterDay(created),amount=Math.round(r()*400000)/100,id='tr'+i+'-'+k;
   d.transactions.push({...tx(id+'-out',1,'expense',amount,date,created),transfer_id:id},{...tx(id+'-in',2,'income',amount,date,created),transfer_id:id});}
  return {data:d,options:c.options};});
}

test('погашення кредитки після звірки: TS, вбудовані копії і Python збігаються; досилання до дня звірки частку боргу не змінює',async()=>{
 const {financeProjection,budgetDebtSummary}=await mod('budget.ts'),inline=embedded(),cases=withRepayments(generate(200,99),5),py=python(cases);
 const inlineSummary=new Function(block('BANK CHECK')+block('MONTHLY SETTINGS')+block('MONTHLY PERIOD BUDGET')+block('DEBT BUDGET HELPERS')+';return budgetDebtSummary')();
 let paid=0,checkedPaid=0;
 cases.forEach((c,i)=>{
  const ts=JSON.parse(JSON.stringify(financeProjection(c.data,c.options)));
  assert.deepEqual(JSON.parse(JSON.stringify(inline(c.data,c.options))),ts,'вбудована проєкція, набір '+i);
  assert.deepEqual(py[i],ts,'Python, набір '+i);
  const s=JSON.parse(JSON.stringify(budgetDebtSummary(c.data,ASOF)));
  assert.deepEqual(JSON.parse(JSON.stringify(inlineSummary(c.data,ASOF))),s,'вбудований budgetDebtSummary, набір '+i);
  if(s.cardPaymentsCents>0){paid++;if(c.data.accounts[1].bank_checked_at)checkedPaid++;}
 });
 assert.ok(paid>=40&&checkedPaid>=20,'наборів із погашенням боргу: '+paid+', із них зі звіркою: '+checkedPaid);
 // точковий приклад: борг 5000 на звірці, після неї погашення 3000; забута витрата 2000 з датою до дня звірки нічого не міняє
 const card=credit({bank_checked_at:CHECK}),repay=[{...tx('o',1,'expense',3000,'2026-12-08','2026-12-08T10:00:00Z'),transfer_id:'x'},{...tx('i',2,'income',3000,'2026-12-08','2026-12-08T10:00:00Z'),transfer_id:'x'}];
 const late=tx('late',2,'expense',2000,'2026-12-03','2026-12-06T09:00:00Z');
 const a=budgetDebtSummary(data([debit({balance:9000}),card],repay),ASOF),b=budgetDebtSummary(data([debit({balance:9000}),card],[late,...repay]),ASOF);
 assert.equal(a.cardPaymentsCents,300000);assert.deepEqual(b,a);
 assert.equal(inlineSummary(data([debit({balance:9000}),card],[late,...repay]),ASOF).cardDebtCents,200000);
});

// запобіжник: кожне порівняння часу внесення операції з міткою балансу її рахунку стоїть поруч із правилом звірки.
// Нове місце без правила тест зловить; операції без рахунку і вікна завантаження сюди не входять (їх правило не стосується).
test('усі місця похідного залишку рахунку застосовують правило звірки',()=>{
 const read=f=>fs.readFileSync(path.join(root,f),'utf8');
 const stampCmp=/(?:Date\.parse\(t\.created_at(?:\|\|'')?\)|tsMs\(t\.created_at\)|time\((?:t|target)\))\s*(?:>|<=)\s*(?:since\b|stamp\b|Date\.parse\(a\.balance_updated_at[! ]?\)|tsMs\(a\.balance_updated_at\))/g;
 const unassigned=/account_id\s*[!=]=\s*null[^;]*source/;
 const sites=text=>{const all=[...text.matchAll(stampCmp)].filter(m=>!unassigned.test(text.slice(Math.max(0,m.index-140),m.index)));for(const m of all)assert.ok(text.slice(m.index,m.index+m[0].length+40).includes('sinceBankCheck('),'без правила звірки: '+text.slice(Math.max(0,m.index-80),m.index+m[0].length+60));return all.length;};
 assert.equal(sites(read('supabase/functions/_shared/budget.ts')),6);
 assert.equal(sites(read('supabase/functions/_shared/own-history.ts')),1);
 assert.equal(sites(html),9);
 const py=read('scripts/budget_pool.py');
 assert.equal((py.match(/since_bank_check\(checked, ?\w+\)/g)||[]).length,4);
});

test('міграція 57: копія для CLI дослівна, поле необовʼязкове, запис звірки одним оператором, переказ із тим самим правилом',()=>{
 const sql=fs.readFileSync(path.join(root,'57-bank-checked-at.sql'),'utf8');
 assert.equal(sql,fs.readFileSync(path.join(root,'supabase/migrations/20261206075301_bank_checked_at.sql'),'utf8'));
 assert.match(sql,/alter table public\.accounts add column if not exists bank_checked_at timestamptz;/);
 const fn=sql.slice(sql.indexOf('create or replace function public.set_bank_balance('),sql.indexOf('end $$;'));
 assert.match(fn,/security invoker/);assert.doesNotMatch(fn,/security definer/i);
 assert.equal((fn.match(/balance_updated_at=ts, bank_checked_at=ts/g)||[]).length,2);
 assert.match(sql,/revoke all on function public\.set_bank_balance\(bigint,numeric,numeric,date\) from public, anon;/);
 assert.match(sql,/created_at>src\.balance_updated_at and \(src\.bank_checked_at is null or date>=\(src\.bank_checked_at at time zone 'Europe\/Kyiv'\)::date\) and date<=/);
 // решта тіла переказу дослівно з міграції 49 (без рядка вибірки операцій джерела)
 const norm=s=>s.toLowerCase().replace(/\s+/g,'');
 const old=fs.readFileSync(path.join(root,'49-general-transfers-account-order.sql'),'utf8');
 const cut=(s,a,b)=>{const i=s.toLowerCase().indexOf(a);assert.ok(i>=0,a);const j=s.indexOf(b,i);assert.ok(j>i,b);return s.slice(i,j);};
 const was=norm(cut(old,'declare actor uuid;','end $$;')),now=norm(cut(sql,'declare actor uuid; src','end $function$;'));
 assert.equal(now.replace("and(src.bank_checked_atisnullordate>=(src.bank_checked_atattimezone'europe/kyiv')::date)",''),was);
});

test('застосунок: «У банку зараз» пише через set_bank_balance, «Звірити» мітку звірки не чіпає, форма ставить її разом із міткою балансу',()=>{
 const line=start=>{const l=html.split(/\r?\n/).find(x=>x.startsWith(start));assert.ok(l,start);return l;};
 const bank=line('const setBankBalance=async function(a,balance,debt,month)');
 // місяць боргу: свій (кошик чи збережений), і лише коли його немає, обраний у формі
 assert.match(bank,/dm=bankDebtMonth\(a\)\|\|month\|\|null/);
 assert.match(bank,/sb\.rpc\('set_bank_balance',\{p_account_id:a\.id,p_balance:balance,p_debt:cr\?debt:null,p_debt_month:dm\}\)/);
 assert.doesNotMatch(bank,/from\('accounts'\)/);
 assert.doesNotMatch(line('const reconcileAcc=async function(a)'),/bank_checked_at/);
 // хвиля 3: рядок запису рахунку (новий рахунок і зміни в аркуші) будує accRow
 assert.match(line('const accRow=function(e)'),/row\.bank_checked_at=row\.balance_updated_at/);
 // хвиля 3: «У банку зараз» в аркуші рахунку, як і раніше лише для ручних рахунків (не Monobank)
 assert.match(html,/!a\.mono_account_id&&p\.onBank\?h\('div',\{key:'bank',className:'acct-bank'\},h\('div',\{className:'account-history-actions'\},h\(BankNow,/);
 // бойове читання рахунків бере всі колонки, тож нове поле доходить до рушія без окремого переліку
 // хвиля 3: друге читання це архів (active=false); кожне читання рахунків бере всі колонки
 const reads=html.match(/from\('accounts'\)\.select\([^)]*\)\.eq\('active',(true|false)\)/g)||[];assert.equal((html.match(/from\('accounts'\)\.select\(/g)||[]).length,reads.length);assert.deepEqual(reads.map(r=>r.includes("select('*')")),[true,true]);assert.match(html,/from\('accounts'\)\.select\('\*'\)\.eq\('active',true\)/);
 const sw=fs.readFileSync(path.join(root,'sw.js'),'utf8');
 assert.match(html,/const APP_VER = 'v243'/);assert.match(sw,/const CACHE = 'cashflow-v243'/);
});

test('bankNum: сума з банку з пробілами й комою, до копійок, без відʼємних і зайвих знаків',()=>{
 const pick=n=>html.split(/\r?\n/).find(l=>l.startsWith('function '+n+'('));
 const bankNum=new Function(pick('bankNum')+';return bankNum')();
 assert.equal(bankNum('12 345,67'),12345.67);assert.equal(bankNum('0'),0);assert.equal(bankNum('1 000.5'),1000.5);
 for(const bad of ['','-5','1.234','1,2,3','abc','1e3',null,undefined,'12345678901'])assert.equal(bankNum(bad),null,String(bad));
});

test('історія власних коштів: на кредитній картці досилання до дня звірки не дає дельти; дебетовий рахунок показує операцію на її дату',async()=>{
 const {ownCashDeltas}=await mod('own-history.ts'),{deriveAccounts}=await mod('budget.ts');
 const inline=new Function(block('BANK CHECK')+block('OWN CASH HISTORY')+';return ownCashDeltas')();
 const ops=id=>[tx(1,id,'expense',200,'2026-12-03','2026-12-06T08:00:00Z'),tx(2,id,'expense',60,'2026-12-07','2026-12-07T10:00:00Z')];
 const run=(f,a,list)=>JSON.parse(JSON.stringify(f([a],list,deriveAccounts([a],list),ASOF)));
 // кредитна картка з власними коштами: історія відтворюється від збереженого залишку тими самими операціями, що й похідний залишок
 const card=extra=>credit({balance:1000,debt:0,debt_month:null,...extra});
 assert.deepEqual(run(ownCashDeltas,card({bank_checked_at:CHECK}),ops(2)),{'2026-12-07':-6000});
 assert.equal(deriveAccounts([card({bank_checked_at:CHECK})],ops(2))[0].balance,940);
 assert.deepEqual(run(ownCashDeltas,card(),ops(2)),{'2026-12-03':-20000,'2026-12-07':-6000});
 // дебетовий рахунок: історія йде назад від поточного залишку за датами операцій, мітки на неї не впливають
 for(const a of [debit({bank_checked_at:CHECK}),debit()])assert.deepEqual(run(ownCashDeltas,a,ops(1)),{'2026-12-03':-20000,'2026-12-07':-6000});
 for(const a of [card({bank_checked_at:CHECK}),card(),debit({bank_checked_at:CHECK})])assert.deepEqual(run(inline,a,ops(a.id)),run(ownCashDeltas,a,ops(a.id)));
});

test('bankDebtMonth: найстарший кошик боргу, але не раніше збереженого місяця; без боргу порожньо',()=>{
 const src=html.split(/\r?\n/).find(l=>l.startsWith('function bankDebtMonth('));assert.ok(src);
 const f=new Function(src+';return bankDebtMonth')();
 assert.equal(f({}),'');
 assert.equal(f({debt_month:null,debt_months:[]}),'');
 assert.equal(f({debt_month:'2026-10-01'}),'2026-10-01');
 assert.equal(f({debt_month:'2026-10-15T00:00:00Z'}),'2026-10-01');
 assert.equal(f({debt_months:[['2026-09',100],['2026-10',50]]}),'2026-09-01');
 assert.equal(f({debt_month:'2026-10-01',debt_months:[['2026-09',100]]}),'2026-10-01');
 assert.equal(f({debt_month:'2026-08-01',debt_months:[['2026-09',100]]}),'2026-09-01');
});

// серверні файли, що читають мітку балансу: новий файл у переліку означає перевірити, чи не рахує він залишок рахунку повз правило
test('мітку балансу на сервері читають лише відомі файли',()=>{
 const dir=path.join(root,'supabase/functions'),found=[];
 const walk=d=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){const f=path.join(d,e.name);if(e.isDirectory())walk(f);else if(e.name.endsWith('.ts')&&fs.readFileSync(f,'utf8').includes('balance_updated_at'))found.push(path.relative(dir,f).split(path.sep).join('/'));}};
 walk(dir);
 assert.deepEqual(found.sort(),[
  '_shared/bot-data.ts',        // читає колонки рахунку для рушія, разом із bank_checked_at
  '_shared/bot-reports.ts',     // histOf: операції без рахунку після найранішої мітки (правило звірки їх не стосується)
  '_shared/bot-status.ts',      // межа вікна завантаження операцій; рахунки читає всіма колонками
  '_shared/budget.ts',          // рушій, під запобіжником вище
  '_shared/family-status.ts',   // віддає мітку як є
  '_shared/finance-message.ts', // віддає мітку як є
  '_shared/freshness.ts',       // давність запису, не залишок
  '_shared/mono-accounts.ts',   // рахунки Monobank
  '_shared/mono-refresh.ts',    // рахунки Monobank
  '_shared/own-history.ts',     // рушій, під запобіжником вище
 ]);
 assert.match(fs.readFileSync(path.join(dir,'_shared/bot-data.ts'),'utf8'),/balance_updated_at,bank_checked_at/);
 assert.match(fs.readFileSync(path.join(dir,'_shared/bot-status.ts'),'utf8'),/from\('accounts'\)\.select\('\*'\)/);
});
