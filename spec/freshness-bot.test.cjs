// Свіжість ручного рахунку в боті: правило з scripts/freshness_ref.py, вектори spec/fixtures/freshness.json.
// Нагадування в ранковому підсумку лише для рахунків із nudge; без них підсумок той самий до байта.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {botFixture}=require('./bot-fixture.cjs');
const vectors=require('./fixtures/freshness.json');
const mod=f=>import(pathToFileURL(path.resolve(__dirname,'../supabase/functions/_shared/'+f)).href);

test('accFreshness дає рівно expected еталона на кожному векторі',async()=>{
 const {accFreshness}=await mod('freshness.ts');
 assert.equal(vectors.cases.length,16);
 for(const c of vectors.cases)assert.deepEqual(accFreshness(c.account,c.txs,vectors.today),c.expected,c.name);
});

test('staleNudges: лише рахунки з nudge, у порядку sort_order, назва як є',async()=>{
 const {staleNudges}=await mod('freshness.ts');
 const old='2026-10-21T08:00:00Z',tx=(account_id,created_at)=>({account_id,created_at});
 const accounts=[{id:1,name:'Ощадбанк',sort_order:2,balance_updated_at:old},{id:2,name:'Готівка',sort_order:1,balance_updated_at:old},
  {id:3,name:'Monobank',sort_order:0,mono_account_id:'m1',balance_updated_at:old},{id:4,name:'ПриватБанк',sort_order:3,balance_updated_at:old},{id:5,name:null,sort_order:4,balance_updated_at:old}];
 // 1: 7 днів (нагадати), 2: 4 дні (нагадати), 3: Monobank, 4: 5 днів (без нагадування), 5: без назви, 10 днів (нагадати, назва лишається порожньою)
 const txs=[tx(1,'2026-11-28T10:00:00Z'),tx(2,'2026-12-01T10:00:00Z'),tx(3,'2026-11-01T10:00:00Z'),tx(4,'2026-11-30T10:00:00Z'),tx(5,'2026-11-25T10:00:00Z')];
 assert.deepEqual(staleNudges(accounts,txs,'2026-12-05'),[{name:'Готівка',days:4},{name:'Ощадбанк',days:7},{name:null,days:10}]);
 // без sort_order порядок вхідний (вибірка бота вже впорядкована за sort_order)
 const plain=accounts.slice(0,2).map(({sort_order,...a})=>a);
 assert.deepEqual(staleNudges(plain,txs,'2026-12-05').map(x=>x.name),['Ощадбанк','Готівка']);
 assert.deepEqual(staleNudges([],txs,'2026-12-05'),[]);
 assert.deepEqual(staleNudges(null,null,'2026-12-05'),[]);
});

async function digestSetup(){
 const [E,rep,rich]=await Promise.all([mod('budget.ts'),mod('bot-reports.ts'),mod('rich-send.ts')]);
 const fx=botFixture();
 const pr=E.financeProjection({accounts:fx.accounts,fixed:fx.fixed,credits:fx.credits,salary:fx.salary,categories:fx.categories,transactions:fx.transactions},{asof:fx.today,through:rep.plusDays(fx.today,120)});
 return {rep,rich,fx,pr};
}
// Підсумок фікстури до появи нагадувань (знято з formatDigest до зміни)
const GOLDEN='☀️ Доброго ранку! 12.10\nСуми в ₴\n<pre>Баланс                -33 428\nНе вистачає до 21.10      401</pre>\n\n<pre>Платежі                  Сума    \nСьогодні\n  Прибирання              500\nЗавтра, 13.10\n  Інтернет                300\n  Телефон (розстрочка)  1 500\n  Разом завтра          1 800</pre>';
const ACTION='Надішліть скриншот операцій із банку або внесіть їх у застосунку.';
// Ощадбанк (id 1) і Готівка (id 5): мітка балансу давня, остання операція 7 і 4 дні тому
const staleFixture=(fx,ids)=>({
 accounts:fx.accounts.map(a=>ids.includes(a.id)?{...a,balance_updated_at:'2026-08-01T07:00:00Z'}:a),
 txs:fx.transactions.map(t=>ids.includes(Number(t.account_id))?{...t,created_at:Number(t.account_id)===1?'2026-10-05T10:00:00Z':'2026-10-08T10:00:00Z'}:t),
});

test('підсумок без застарілих рахунків той самий до байта',async()=>{
 const {rep,fx,pr}=await digestSetup();
 assert.equal(rep.formatDigest(pr,fx.credits,fx.transactions,fx.today),GOLDEN);
 assert.equal(rep.formatDigest(pr,fx.credits,fx.transactions,fx.today,null,fx.accounts),GOLDEN);
});

test('підсумок з одним і двома застарілими рахунками: рядок на рахунок і одна дія в кінці',async()=>{
 const {rep,rich,fx,pr}=await digestSetup();
 const one=staleFixture(fx,[1]);
 const t1=rep.formatDigest(pr,fx.credits,one.txs,fx.today,null,one.accounts);
 assert.ok(t1.startsWith(GOLDEN),'нагадування лише дописується після платежів');
 assert.equal(t1,GOLDEN+'\n\nОщадбанк: 7 дн. без операцій\n'+ACTION);
 const two=staleFixture(fx,[1,5]);
 const t2=rep.formatDigest(pr,fx.credits,two.txs,fx.today,null,two.accounts);
 assert.equal(t2,GOLDEN+'\n\nОщадбанк: 7 дн. без операцій\nГотівка: 4 дн. без операцій\n'+ACTION);
 // Таблиці йдуть картинкою, нагадування в підписі
 const r=rich.richReport(t2);
 assert.ok(r,'richReport не відмовляє');
 assert.ok(r.caption.endsWith('Ощадбанк: 7 дн. без операцій\nГотівка: 4 дн. без операцій\n'+ACTION),r.caption);
});

test('назва рахунку в нагадуванні екранується для HTML',async()=>{
 const {rep,fx,pr}=await digestSetup();
 const one=staleFixture(fx,[1]);
 const accounts=one.accounts.map(a=>a.id===1?{...a,name:'Ощад <&>'}:a);
 assert.match(rep.formatDigest(pr,fx.credits,one.txs,fx.today,null,accounts),/\nОщад &lt;&amp;&gt;: 7 дн\. без операцій\n/);
});
