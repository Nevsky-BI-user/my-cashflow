// Усі картки Monobank стають рахунками, історія за 31 день, перекази між власними картками (07.12.2026)
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..');
const imp=f=>import(pathToFileURL(path.join(root,'supabase/functions/_shared/'+f)).href);
const allowed=e=>['gotnewmess@gmail.com','kovtunenko.yulchik@gmail.com'].includes(String(e||'').toLowerCase());
const users={husband:{id:'husband',email:'gotnewmess@gmail.com'}};
// Справжній час: monoBalancePatch ставить balance_updated_at за годинником, тож фіксована дата ламала перевірку свіжості після неї
const NOW=Date.now();

// Памʼятна база: фільтри eq/neq/in/is/not, insert з унікальними полями (23505), update, rpc
function makeDb(db,{unique={accounts:['mono_account_id'],transactions:['source_id']},rpc}={}){
 let seq=1000;const log=[];
 const sb={auth:{admin:{getUserById:async id=>({data:{user:users[id]}})}},log,
  rpc:async(name,args)=>{log.push({rpc:name,args});return rpc?rpc(name,args,db):{data:null,error:null}},
  from(table){const f=[];let mode='read',write=null,single=false,lim=Infinity,desc=null;
   const q={select(){return q},eq(k,v){f.push(r=>r[k]===v);return q},neq(k,v){f.push(r=>r[k]!==v);return q},in(k,v){f.push(r=>v.includes(r[k]));return q},
    is(k,v){f.push(r=>(r[k]??null)===v);return q},not(k,o,v){f.push(r=>(r[k]??null)!==v);return q},order(k,o){if(o&&o.ascending===false)desc=k;return q},limit(n){lim=n;return q},
    single(){single=true;return q},maybeSingle(){single=true;return q},insert(v){mode='insert';write=v;return q},update(v){mode='update';write=v;return q},
    then(res,rej){db[table]||=[];
     if(mode==='insert'){const list=Array.isArray(write)?write:[write];
      for(const r of list)for(const k of unique[table]||[])if(r[k]!=null&&db[table].some(x=>x[k]===r[k]))return Promise.resolve({data:null,error:{code:'23505',message:'dup'}}).then(res,rej);
      const out=list.map(r=>({id:seq++,...r}));db[table].push(...out);log.push({insert:table,rows:out});
      return Promise.resolve({data:single?out[0]:out,error:null}).then(res,rej);}
     let rows=db[table].filter(r=>f.every(x=>x(r)));if(desc)rows=rows.slice().sort((a,b)=>(b[desc]??0)-(a[desc]??0));rows=rows.slice(0,lim);
     if(mode==='update'){for(const r of rows)Object.assign(r,write);log.push({update:table,write});}
     return Promise.resolve({data:single?(rows[0]||null):rows,error:null}).then(res,rej);}};return q;}};
 return sb;
}
const card=(id,extra={})=>({id,currencyCode:980,type:'black',maskedPan:['5375******'+id.slice(-4).padStart(4,'0')],balance:0,creditLimit:0,...extra});
function world(cards,{accounts}={}){
 const db={profiles:[{id:'husband',mono_token:'tok'}],
  accounts:accounts||[{id:3,user_id:'husband',bank:'mono',name:'Monobank · Віталік',mono_account_id:'black1',balance:1,debt:0,credit_limit:0,sort_order:2,balance_updated_at:'2026-12-07T07:00:00Z'},
   {id:1,user_id:'wife',bank:'oschad',name:'Ощадбанк',sort_order:5}],transactions:[]};
 const calls=[],sleeps=[],waits=[];
 const fetch=async url=>{calls.push(url);if(url.endsWith('/client-info'))return Response.json({accounts:cards});
  if(url.includes('/statement/'))return Response.json([{id:'s1',time:NOW/1000-86400*3,amount:-50000,description:'Сільпо',mcc:5411},{id:'s2',time:NOW/1000-86400,amount:2000000,description:'Зарплата'}]);
  return Response.json({});};
 const sb=makeDb(db);
 const deps={sb,fetch,supabaseUrl:'https://x.test',serviceRole:'sr',allowed,nowMs:()=>NOW,sleep:async ms=>{sleeps.push(ms)},waitUntil:p=>waits.push(p)};
 return {db,calls,sleeps,waits,sb,deps};
}

test('нова гривнева картка стає рахунком; валютні, ФОП і вже привʼязані ні; повторний запуск нічого не додає',async()=>{
 const {refreshMonoAccounts}=await imp('mono-refresh.ts');
 const w=world([card('black1',{balance:1402222,maskedPan:['5375******4388','4441******4388']}),card('white1',{type:'white',balance:2159016,maskedPan:['4441******1658']}),
  card('usd1',{currencyCode:840}),card('eur1',{currencyCode:978,balance:24}),card('fop1',{type:'fop',balance:500}),card('miu1',{type:'madeInUkraine',maskedPan:['4874******2975']})]);
 const r=await refreshMonoAccounts(w.deps);
 assert.equal(r.ok,true);assert.equal(r.added,2);
 const white=w.db.accounts.find(a=>a.mono_account_id==='white1'),miu=w.db.accounts.find(a=>a.mono_account_id==='miu1');
 assert.deepEqual({name:white.name,bank:white.bank,kind:white.kind,user:white.user_id,last4:white.card_last4,balance:white.balance,debt:white.debt,owner:white.owner??null,active:white.active,currency:white.currency},
  {name:'Monobank Біла',bank:'mono',kind:'debit',user:'husband',last4:'1658',balance:21590.16,debt:0,owner:null,active:true,currency:'UAH'});
 assert.equal(miu.name,'Monobank Зроблено в Україні');assert.equal(miu.card_last4,'2975');
 assert.deepEqual([white.sort_order,miu.sort_order],[6,7]);
 assert.equal(white.mono_history_since,new Date(NOW-31*86400000).toISOString());
 for(const id of ['usd1','eur1','fop1'])assert.equal(w.db.accounts.some(a=>a.mono_account_id===id),false,id);
 assert.ok(r.accounts.some(a=>a.id===white.id));
 const again=await refreshMonoAccounts({...w.deps,nowMs:()=>NOW+120000});
 assert.equal(again.added,0);assert.equal(w.db.accounts.filter(a=>a.mono_account_id==='white1').length,1);
});

test('кредитна картка: борг і ліміт з Monobank, вид credit',async()=>{
 const {refreshMonoAccounts}=await imp('mono-refresh.ts');
 const w=world([card('black1'),card('cr1',{balance:300000,creditLimit:1000000,maskedPan:['5375******7777']})]);
 await refreshMonoAccounts(w.deps);
 const a=w.db.accounts.find(x=>x.mono_account_id==='cr1');
 assert.deepEqual([a.kind,a.balance,a.debt,a.credit_limit],['credit',0,7000,10000]);
});

test('гонка з другим запуском: 23505 означає вже додано, без помилки і без подвійного лічильника',async()=>{
 const {refreshMonoAccounts}=await imp('mono-refresh.ts');
 const w=world([card('black1'),card('white1',{type:'white'})]);
 const ins=w.sb.from.bind(w.sb);let raced=false;
 w.deps.sb={...w.sb,from(t){const q=ins(t);if(t==='accounts'&&!raced){const orig=q.insert;q.insert=v=>{if(v&&v.mono_account_id==='white1'&&!raced){raced=true;w.db.accounts.push({id:77,user_id:'husband',bank:'mono',mono_account_id:'white1'});}return orig(v)};}return q}};
 const r=await refreshMonoAccounts(w.deps);
 assert.equal(r.ok,true);assert.equal(r.added,0);assert.equal(w.db.accounts.filter(a=>a.mono_account_id==='white1').length,1);
});

test('мігрований рахунок не крадеться автопривʼязкою: стара картка переходить на новий id, дубля немає',async()=>{
 const {refreshMonoAccounts}=await imp('mono-refresh.ts');
 const w=world([card('black2',{balance:500})]);
 await refreshMonoAccounts(w.deps);
 const monoRows=w.db.accounts.filter(a=>a.bank==='mono');
 assert.equal(monoRows.length,1);assert.equal(monoRows[0].id,3);assert.equal(monoRows[0].mono_account_id,'black2');
});

test('історія: одна виписка на токен за запуск, 31 день, після 61 с; позначка знімається лише після запису',async()=>{
 const {refreshMonoAccounts}=await imp('mono-refresh.ts');
 const w=world([card('black1'),card('white1',{type:'white'}),card('miu1',{type:'madeInUkraine'})]);
 await refreshMonoAccounts(w.deps);await Promise.all(w.waits);
 const st=w.calls.filter(u=>u.includes('/statement/'));
 assert.equal(st.length,1);assert.deepEqual(w.sleeps,[61000]);
 const m=st[0].match(/statement\/(\w+)\/(\d+)\/(\d+)/);
 assert.equal(Number(m[3])-Number(m[2]),31*86400);
 const done=w.db.accounts.filter(a=>a.mono_account_id&&a.mono_history_since==null&&a.id!==3).map(a=>a.mono_account_id);
 assert.equal(done.length,1);assert.equal(m[1],done[0]);
 const tx=w.db.transactions;assert.equal(tx.length,2);
 assert.deepEqual(tx.map(t=>[t.type,t.amount,t.source,t.account_id===w.db.accounts.find(a=>a.mono_account_id===m[1]).id]),[['expense',500,'mono',true],['income',20000,'mono',true]]);
 // повтор: друга картка, дублікати s1/s2 не вставляються вдруге
 w.waits.length=0;await refreshMonoAccounts({...w.deps,nowMs:()=>NOW+120000});await Promise.all(w.waits);
 assert.equal(w.db.accounts.filter(a=>a.mono_history_since).length,0);assert.equal(w.db.transactions.length,2);
});

test('збій виписки (429) лишає позначку історії для наступного запуску',async()=>{
 const {refreshMonoAccounts}=await imp('mono-refresh.ts');
 const w=world([card('black1'),card('white1',{type:'white'})]);
 const f=w.deps.fetch;w.deps.fetch=async(u,i)=>u.includes('/statement/')?new Response('{}',{status:429}):f(u,i);
 await refreshMonoAccounts(w.deps);await Promise.all(w.waits);
 assert.ok(w.db.accounts.find(a=>a.mono_account_id==='white1').mono_history_since);assert.equal(w.db.transactions.length,0);
});

// Перекази між власними картками
function txWorld(rows,accounts){
 const db={accounts:accounts||[{id:3,user_id:'husband',bank:'mono',mono_account_id:'b'},{id:9,user_id:'husband',bank:'mono',mono_account_id:'w'},
  {id:6,user_id:'wife',bank:'mono',mono_account_id:'y'},{id:1,user_id:'husband',bank:'oschad',mono_account_id:null}],transactions:rows};
 const sb=makeDb(db,{rpc:(n,a,d)=>{const t=d.transactions.find(x=>x.id===a.p_transaction_id);const m=d.transactions.find(x=>x.account_id===a.p_other_account_id&&x.amount===t.amount&&x.type!==t.type&&!x.transfer_id);t.transfer_id=m.transfer_id=a.p_request_id;return{data:a.p_request_id,error:null}}});
 return {db,sb};
}
const T=(id,account_id,type,amount,date='2026-12-04',extra={})=>({id,user_id:'husband',account_id,type,amount,date,source:'mono',transfer_id:null,fixed_id:null,credit_id:null,...extra});

test('переказ між власними картками Monobank зшивається функцією mark_transaction_transfer',async()=>{
 const {pairMonoTransfer}=await imp('mono-transfer.ts');
 const w=txWorld([T(267,3,'income',20000),T(300,9,'expense',20000)]);
 assert.equal(await pairMonoTransfer(w.sb,w.db.transactions[1],()=>'req-1'),true);
 const call=w.sb.log.find(x=>x.rpc);assert.deepEqual(call.args,{p_request_id:'req-1',p_transaction_id:300,p_other_account_id:3,p_actor_id:'husband'});
 assert.equal(w.db.transactions[0].transfer_id,'req-1');
});

test('без однозначної пари нічого не зшивається',async()=>{
 const {pairMonoTransfer}=await imp('mono-transfer.ts');
 const cases={
  'дві зустрічні':[T(1,3,'income',500),T(2,3,'income',500),T(3,9,'expense',500)],
  'близнюк на своєму рахунку':[T(1,3,'income',500),T(3,9,'expense',500),T(4,9,'expense',500)],
  'інша дата':[T(1,3,'income',500,'2026-12-03'),T(3,9,'expense',500)],
  'інша сума':[T(1,3,'income',501),T(3,9,'expense',500)],
  'той самий тип':[T(1,3,'expense',500),T(3,9,'expense',500)],
  'картка дружини':[T(1,6,'income',500,'2026-12-04',{user_id:'wife'}),T(3,9,'expense',500)],
  'ручна операція':[T(1,3,'income',500,'2026-12-04',{source:'manual'}),T(3,9,'expense',500)],
  'вже переказ':[T(1,3,'income',500,'2026-12-04',{transfer_id:'x'}),T(3,9,'expense',500)],
  'платіж за кредитом':[T(1,3,'income',500),T(3,9,'expense',500,'2026-12-04',{credit_id:5})],
 };
 for(const [name,rows] of Object.entries(cases)){const w=txWorld(rows);const tx=rows.find(r=>r.id===3);
  assert.equal(await pairMonoTransfer(w.sb,tx),false,name);assert.equal(w.sb.log.some(x=>x.rpc),false,name);}
 const w=txWorld([T(1,1,'income',500,'2026-12-04',{source:'manual'}),T(3,9,'expense',500)]);
 assert.equal(await pairMonoTransfer(w.sb,w.db.transactions[1]),false,'не Monobank-рахунок');
});

test('імпорт історії зшиває переказ і не шле його на категоризацію',async()=>{
 const {refreshMonoAccounts}=await imp('mono-refresh.ts');
 const w=world([card('black1'),card('white1',{type:'white'})]);
 w.db.transactions.push({id:267,user_id:'husband',account_id:3,type:'income',amount:20000,date:new Date(NOW-86400000).toISOString().slice(0,10),source:'mono',source_id:'old',transfer_id:null,fixed_id:null,credit_id:null});
 const f=w.deps.fetch;w.deps.fetch=async(u,i)=>u.includes('/statement/')?Response.json([{id:'s9',time:NOW/1000-86400,amount:-2000000,description:'На чорну картку'},{id:'s8',time:NOW/1000-86400*2,amount:-12345,description:'АТБ'}]):f(u,i);
 w.sb.rpc=async(n,a)=>{w.sb.log.push({rpc:n,args:a});for(const t of w.db.transactions)if(t.id===a.p_transaction_id||t.id===267)t.transfer_id=a.p_request_id;return{data:a.p_request_id,error:null}};
 await refreshMonoAccounts(w.deps);await Promise.all(w.waits);
 const cat=w.calls.filter(u=>u.endsWith('/categorize'));
 assert.equal(w.sb.log.filter(x=>x.rpc).length,1);assert.equal(cat.length,1);
 assert.ok(w.db.transactions.find(t=>t.source_id==='s9').transfer_id);assert.equal(w.db.transactions.find(t=>t.source_id==='s8').transfer_id??null,null);
});

// Тип картки Monobank на рахунку (міграція 59, 07.12.2026): колір картки в застосунку йде від типу з банку
test('нова картка несе mono_type з банку; невідомий чи відсутній тип дає null; назва та сама',async()=>{
 const {refreshMonoAccounts}=await imp('mono-refresh.ts');
 const noType=card('nt1',{maskedPan:['5375******1111']});delete noType.type;
 const w=world([card('black1'),card('white1',{type:'white'}),card('miu1',{type:'madeInUkraine'}),card('eaid1',{type:'eAid'}),card('gold1',{type:'gold'}),noType]);
 const r=await refreshMonoAccounts(w.deps);assert.equal(r.added,5);
 const got=Object.fromEntries(w.db.accounts.filter(a=>a.id!==3&&a.mono_account_id).map(a=>[a.mono_account_id,[a.mono_type,a.name]]));
 assert.deepEqual(got,{white1:['white','Monobank Біла'],miu1:['madeInUkraine','Monobank Зроблено в Україні'],eaid1:['eAid','Monobank єПідтримка'],gold1:[null,'Monobank'],nt1:[null,'Monobank']});
 const {newMonoAccountRow}=await imp('mono-accounts.ts');
 assert.equal(newMonoAccountRow(card('p1',{type:'platinum'}),'husband',1,NOW).mono_type,'platinum');
 assert.equal(newMonoAccountRow(card('p2',{type:'Black'}),'husband',1,NOW).mono_type,null,'регістр важить: check у базі точний');
});

test('привʼязаний рахунок: порожній mono_type дописується тим самим оновленням балансу, назва не міняється',async()=>{
 const {refreshMonoAccounts}=await imp('mono-refresh.ts');
 const w=world([card('black1',{balance:1402222})]);
 await refreshMonoAccounts(w.deps);
 const a=w.db.accounts.find(x=>x.id===3);
 assert.deepEqual([a.mono_type,a.name,a.balance],['black','Monobank · Віталік',14022.22]);
 const ups=w.sb.log.filter(x=>x.update==='accounts'&&x.write.mono_account_id==='black1');
 assert.equal(ups.length,1,'одне оновлення на рахунок');assert.equal(ups[0].write.mono_type,'black');
 // тип збігся: поле в оновлення не потрапляє
 w.sb.log.length=0;await refreshMonoAccounts({...w.deps,nowMs:()=>NOW+120000});
 const again=w.sb.log.filter(x=>x.update==='accounts'&&x.write.mono_account_id==='black1');
 assert.equal(again.length,1);assert.equal('mono_type' in again[0].write,false);
});

test('банк без типу чи з невідомим типом: поле не виводиться з назви і не затирається',async()=>{
 const {refreshMonoAccounts}=await imp('mono-refresh.ts');
 const acc=(id,mono,name,mono_type=null)=>({id,user_id:'husband',bank:'mono',name,mono_account_id:mono,mono_type,balance:1,debt:0,credit_limit:0,sort_order:id,balance_updated_at:'2026-12-07T07:00:00Z'});
 const noType=card('c1');delete noType.type;
 const w=world([noType,card('c2',{type:'gold'}),card('c3',{type:null})],{accounts:[acc(3,'c1','Чорна'),acc(4,'c2','Біла','white'),acc(5,'c3','Monobank Platinum')]});
 const r=await refreshMonoAccounts(w.deps);assert.equal(r.ok,true);assert.equal(r.added,0);
 assert.deepEqual(w.db.accounts.map(a=>[a.id,a.mono_type]),[[3,null],[4,'white'],[5,null]]);
 for(const u of w.sb.log.filter(x=>x.update==='accounts'))assert.equal('mono_type' in u.write,false);
});

test('міграція 59: копія для CLI точна, перелік типів той самий, що в коді, без ключів',async()=>{
 const fs=require('node:fs');
 const sql=fs.readFileSync(path.join(root,'59-mono-type.sql'),'utf8');
 assert.equal(sql,fs.readFileSync(path.join(root,'supabase/migrations/20261207181447_mono_type.sql'),'utf8'));
 assert.match(sql,/alter table public\.accounts add column if not exists mono_type text;/);
 const list=sql.match(/mono_type is null or mono_type in \(([^)]*)\)/)[1].split(',').map(s=>s.trim().replace(/'/g,''));
 const {MONO_TYPES}=await imp('mono-accounts.ts');
 assert.deepEqual(list,MONO_TYPES);
 assert.deepEqual(MONO_TYPES,['black','white','platinum','iron','fop','yellow','eAid','madeInUkraine']);
 assert.ok(!/eyJ|service_role|sk-|row level security|policy/i.test(sql),'без ключів і без змін RLS');
 const {ACC_COLS}=await imp('mono-refresh.ts');assert.match(ACC_COLS,/\bmono_type\b/);
});
