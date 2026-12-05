// v236: одна свіжість рахунку в застосунку (index.html) і в боті (_shared/freshness.ts).
// Крім спільних векторів еталона, обидві реалізації мають збігатися на 600 згенерованих рахунках.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const src=html.split(/\r?\n/).find(l=>l.startsWith('function accFreshness('));
const vectors=require('./fixtures/freshness.json');

// детермінований генератор, щоб падіння відтворювалось
const rng=seed=>()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};

test('accFreshness: застосунок і бот дають однаковий результат',async()=>{
 assert.ok(src,'немає accFreshness в index.html');
 const front=new Function(src+'\nreturn accFreshness;')();
 const {accFreshness:bot}=await import(pathToFileURL(path.join(root,'supabase/functions/_shared/freshness.ts')).href);
 for(const c of vectors.cases)assert.deepEqual(front(c.account,c.txs,vectors.today),bot(c.account,c.txs,vectors.today),c.name);
 const r=rng(20261205),today='2026-12-05',end=Date.parse('2026-12-05T21:59:59Z');
 // момент у межах 120 днів до кінця дня; кожен пʼятий притиснутий до півночі за Києвом (22:00 UTC узимку)
 const stamp=()=>{
  let t=end-Math.floor(r()*120*864e5);
  if(r()<0.2)t=Date.UTC(2026,10,1+Math.floor(r()*34),21,59,30)+Math.floor(r()*60000);
  const iso=new Date(t).toISOString();
  return r()<0.5?iso:iso.replace('Z','+00:00');
 };
 let checked=0,stale=0,empty=0;
 for(let i=0;i<600;i++){
  const account={id:r()<0.5?7:'7',name:'Рахунок',active:r()<0.08?false:true,mono_account_id:r()<0.1?'m':null,balance_updated_at:r()<0.1?null:stamp()};
  const n=Math.floor(r()*6),txs=[];
  for(let k=0;k<n;k++)txs.push({account_id:r()<0.7?7:r()<0.5?8:null,created_at:r()<0.05?null:stamp()});
  const a=front(account,txs,today),b=bot(account,txs,today);
  assert.deepEqual(a,b,'випадок '+i+': '+JSON.stringify({account,txs}));
  checked++;if(a===null)empty++;else if(a.stale)stale++;
 }
 // вибірка має зачепити всі гілки, інакше збіг нічого не доводить
 assert.equal(checked,600);
 assert.ok(stale>=30,'застарілих у вибірці: '+stale);
 assert.ok(empty>=30,'без результату у вибірці: '+empty);
});
