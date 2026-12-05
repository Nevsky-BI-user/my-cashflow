// v236: свіжість ручного рахунку в застосунку проти еталону scripts/freshness_ref.py (вектори spec/fixtures/freshness.json).
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const line=name=>{const l=html.split(/\r?\n/).find(l=>l.startsWith('function '+name+'('));assert.ok(l,'немає '+name);return l;};
const fx=JSON.parse(fs.readFileSync(path.join(root,'spec','fixtures','freshness.json'),'utf8'));

test('accFreshness matches every reference vector',()=>{
 const accFreshness=new Function(line('accFreshness')+'\nreturn accFreshness;')();
 assert.equal(fx.cases.length,16);
 for(const c of fx.cases){
  const got=accFreshness(c.account,c.txs,fx.today);
  assert.deepEqual(got,c.expected,c.name);
 }
});
