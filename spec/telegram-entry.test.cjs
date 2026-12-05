const {test,before}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {stripTypeScriptTypes}=require('node:module');
const root=path.join(__dirname,'../supabase/functions');
const source=fs.readFileSync(path.join(root,'telegram-webhook/index.ts'),'utf8');
const kbCode=stripTypeScriptTypes(fs.readFileSync(path.join(root,'_shared/bot-kb.ts'),'utf8').replace(/^export /gm,''));
const kb=new Function(kbCode+';return {KB_BTN,MAIN_KB,ENTRY_KB,ENTRY_INPUT_KB,APP_URL};')();
const fixedCode=stripTypeScriptTypes(fs.readFileSync(path.join(root,'_shared/fixedmatch.ts'),'utf8').replace(/^export /gm,''));
const fixedApi=new Function(fixedCode+';return {fixedCandidates,fixedOccurrence,fixedOccurrenceKey};')();
let todayReports,salaryBot,voiceEntry;
before(async()=>{todayReports=await import(require('node:url').pathToFileURL(path.join(root,'_shared/bot-reports.ts')).href);
  const sal=await import(require('node:url').pathToFileURL(path.join(root,'_shared/salary-bot.ts')).href);
  salaryBot={salaryKeyboard:sal.salaryKeyboard,salaryEditKeyboard:sal.salaryEditKeyboard,parseSalaryAmount:sal.parseSalaryAmount};
  voiceEntry=await import(require('node:url').pathToFileURL(path.join(root,'_shared/voice-entry.ts')).href);});
const code=stripTypeScriptTypes(source.replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\r?\n/gm,''));
const NOW=Date.parse('2026-10-21T10:00:00Z');
class Clock extends Date{constructor(...args){super(...(args.length?args:[NOW]))}static now(){return NOW}}
const entry=(type='income',input='text')=>({kind:'entry',type,input,expires:new Date(NOW+600000).toISOString()});
const receipt=(transactions=[{amount:150,type:'income',currency:'UAH',description:'Переказ',date:'2026-10-20'}])=>({kind:'transactions',complete:true,readable:'good',transactions});
function harness(options={}){
  const state={pending:options.pending??null,rows:[...(options.rows??[])],messages:[],photos:[],requests:[],reports:[],events:[],reportEvents:[],delays:[],writes:0,edits:[]};
  let handler;
  let reportResponse=0;
  const sb={storage:{from:()=>({upload:async()=>({error:options.uploadError?{message:'synthetic'}:null}),download:async()=>({data:{arrayBuffer:async()=>new Uint8Array([1]).buffer}})})},
    from(table){
      const q={filters:[],one:false,mode:'read'};
      for(const name of ['select','order','limit','range','not','or'])q[name]=()=>q;
      q.eq=(k,v)=>{q.filters.push([k,v]);return q};q.is=q.eq;
      q.in=(k,vs)=>{(q.ins??=[]).push([k,vs]);return q};
      q.gte=(k,v)=>{q.min=[k,v];return q};q.lte=(k,v)=>{q.max=[k,v];return q};q.lt=q.lte;
      q.single=q.maybeSingle=()=>{q.one=true;return q};
      q.update=p=>{q.mode='update';q.payload=p;return q};q.insert=p=>{q.mode='insert';q.payload=p;return q};
      q.then=(resolve,reject)=>Promise.resolve().then(()=>{
        if(table==='profiles'){
          if(q.mode==='update'){
            if(options.profileWriteError)return {data:null,error:{message:'synthetic'}};
            if(options.concurrentPending)state.pending=options.concurrentPending;
            const expected=q.filters.find(([k])=>k==='telegram_pending');
            if(expected && JSON.stringify(state.pending)!==JSON.stringify(typeof expected[1]==='string'?JSON.parse(expected[1]):expected[1]))return {data:[],error:null};
            state.pending=q.payload.telegram_pending;state.writes++;return {data:[{id:'u'}],error:null};
          }
          if(options.profileReadError)return {data:null,error:{message:'synthetic'}};
          return {data:options.unlinked?null:{id:'u',telegram_pending:state.pending},error:null};
        }
        if(table==='categories')return {data:options.refundCategories??[],error:null};
        if(table==='accounts')return {data:options.accounts??[{id:7,name:'Картка',kind:'debit',bank:'privat',is_salary:true,active:true,card_last4:'1234'}],error:null};
        if(table==='transactions'){
          if(q.mode==='update' && q.payload.category_id != null && options.concurrentManualCategory){
            const current=state.rows.find(r=>q.filters.some(([k,v])=>k==='id'&&r.id===v));
            if(current){current.category_id=999;current.auto_categorized=false;}
          }
          if(q.mode==='insert'){
            if(options.insertError)return {data:null,error:{message:'synthetic'}};
            const rows=(Array.isArray(q.payload)?q.payload:[q.payload]).map((r,i)=>({...r,id:state.rows.length+i+1}));
            if(rows.some(r=>state.rows.some(old=>r.source_id===old.source_id)))return {data:null,error:{code:'23505'}};
            state.rows.push(...rows);state.events.push('insert');return {data:q.one?rows[0]:rows,error:null};
          }
          const rows=state.rows.filter(r=>q.filters.every(([k,v])=>v==null?r[k]==null:r[k]===v)&&(!q.ins||q.ins.every(([k,vs])=>vs.includes(r[k])))&&(!q.min||r[q.min[0]]>=q.min[1])&&(!q.max||r[q.max[0]]<=q.max[1]));
          if(q.mode==='update'){
            if(q.payload.category_id != null && options.refundUpdateError)return {data:null,error:{message:'synthetic'}};
            for(const row of rows)Object.assign(row,q.payload);
          }
          return {data:q.one?rows[0]??null:rows,error:null};
        }
        if(table==='salary_payouts'){const found=(options.salaryPayouts??[]).filter(r=>q.filters.every(([k,v])=>r[k]===v));return {data:q.one?found[0]??null:found,error:null};}
        return {data:q.one?null:[],error:null};
      }).then(resolve,reject);return q;
    }};
  const fetch=async(url,init)=>{
    if(url.includes('anthropic')){state.requests.push(JSON.parse(init.body));return {ok:!options.ocrError,json:async()=>({stop_reason:'end_turn',content:[{type:'text',text:JSON.stringify(options.ocr??receipt())}]})};}
    if(url.includes('/getFile'))return {json:async()=>({ok:true,result:{file_path:'photo.jpg'}})};
    if(url.includes('/file/'))return {ok:true,arrayBuffer:async()=>new Uint8Array(options.imageBytes??[1]).buffer};
    if(url.includes('/sendMessage')){
      const message=JSON.parse(init.body);state.messages.push(message);
      if(message.text.startsWith('🧾')||message.text.startsWith('⚠️ Звіт')){
        state.reportEvents.push(message.text);
        const response=options.reportResponses?.[reportResponse++]??{status:200,body:{ok:true}};
        if(response.network)throw new Error('synthetic transport failure');
        return {ok:response.status>=200&&response.status<300,status:response.status,json:async()=>response.body};
      }
      if(message.text.startsWith('⚠️')){
        state.events.push('warning');
        if(options.warningError==='network')throw new Error('synthetic');
        return {ok:options.warningError!=='http',json:async()=>({ok:options.warningError!=='api'})};
      }
    }
    if(url.includes('/sendPhoto'))state.photos.push(init.body);
    if(url.includes('/editMessageText'))state.edits.push(JSON.parse(init.body));
    return {ok:true,json:async()=>({ok:true})};
  };
  const bindings={salaryOptions:options.salaryOptions??(async()=>({choices:[]})),...salaryBot,recordSalary:async(...args)=>{state.salary=(state.salary??[]).concat([args.slice(1)]);return options.recordSalary?options.recordSalary(...args):{status:'invalid'}},
    editSalaryAmount:async(...args)=>{state.salaryEdits=(state.salaryEdits??[]).concat([args.slice(1)]);return options.editSalaryAmount?options.editSalaryAmount(...args):{status:'missing'}},
    loadFinance:async()=>{if(options.adviceError)throw new Error('synthetic');return {input:{},projection:{}}},repaymentAdvice:()=>({}),repaymentAdviceText:()=>'',...kb,...fixedApi,createClient:()=>sb,fetch,Date:Clock,Deno:{env:{get:n=>n==='TELEGRAM_ALLOWED_IDS'?'1':'test'},serve:fn=>{handler=fn}},
    notEntry:t=>voiceEntry.notEntry(t),creditPaid:()=>[],matchCredit:()=>null,parsePaidCallback:todayReports.parsePaidCallback,__track:(name)=>state.reports.push(name),console:{log(){},error(){}},
    todayExpensesModel:todayReports.todayExpensesModel,formatTodayExpenses:m=>options.todayPages??todayReports.formatTodayExpenses(m),
    setTimeout:(fn,ms)=>{state.delays.push(ms);state.reportEvents.push('pause:'+ms);fn();return 0},
    __finance:()=>({projection:{},today:options.reportToday??'2026-10-21',txs:state.rows,cats:options.categories??[],accounts:options.accounts??[]}),
    formatWeek:()=>'',weekModel:()=>({}),richReport:()=>null,formatMonth:()=>'',monthModel:()=>({}),
    __sections:async()=>{if(options.sectionsError)throw new Error('synthetic');return options.sections??{top:['Баланс: 1 ₴'],cards:['Картки:','Картка: 1 ₴'],installments:[],due:['Найближчі платежі:','25.11 · Інтернет: 300 ₴'],unassigned:[]}},
    __recent:async()=>options.recent===undefined?['Останні операції:','21.10 · кава: -150,00 ₴']:options.recent};
  if(options.voiceMods)Object.assign(bindings,voiceBindings(state,options,bindings.fetch));
  // Підставляємо лише фінансовий вміст: реальні reply/sendPhoto формують Telegram payload.
  new Function(...Object.keys(bindings),code+`;freeBlock=async()=>__sections();recentSection=async()=>__recent();last=async(chat,kb)=>reply(chat,'Останні',kb);chartReport=async(chat,d,kb)=>sendPhoto(chat,new Uint8Array([1]),'Графік','chart.png',kb);budgetReport=async(chat,d,kb)=>{await reply(chat,'Бюджет',kb);await sendPhoto(chat,new Uint8Array([1]),'Бюджет','budget.png')};withFinance=async(chat,fn)=>{__track('finance');await fn(chat,__finance())};`)(...Object.values(bindings));
  let next=1;
  const send=async(text,extra={})=>{
    const update={update_id:extra.update_id??next++,message:{chat:{id:1,type:'private'},from:{id:1},date:NOW/1000,...(text?{text}:{}),...extra}};
    return handler(new Request('https://local/webhook',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':extra.secret??'test'},body:JSON.stringify(update)}));
  };
  const callback=async(data)=>handler(new Request('https://local/webhook',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':'test'},
    body:JSON.stringify({update_id:next++,callback_query:{id:'callback',from:{id:1},data,message:{message_id:1,chat:{id:1,type:'private'}}}})}));
  return {state,send,photo:(extra={})=>send(null,{photo:[{file_id:'photo'}],...extra}),callback,options};
}

test('income and expense buttons guide text entry and preserve legacy direct commands',async()=>{
  for(const type of ['income','expense']){
    const h=harness();await h.send(kb.KB_BTN[type]);assert.equal(h.state.pending.input,'choose');
    await h.send(kb.KB_BTN.text);assert.equal(h.state.pending.input,'text');
    await h.send('150 кава');assert.equal(h.state.rows[0].type,type);assert.equal(h.state.pending,null);
  }
  for(const [text,type] of [['+150 подарунок','income'],['150 кава','expense'],['/income 150 подарунок','income'],['/дохід 150 подарунок','income'],['/expense 150 кава','expense']]){
    const h=harness();await h.send(text);assert.equal(h.state.rows[0]?.type,type,text);
  }
});
test('wrong method, contradictory sign and /yes cannot write an entry',async()=>{
  for(const text of ['-150 помилка','/yes','не число']){
    const h=harness({pending:entry()});await h.send(text);assert.equal(h.state.rows.length,0);assert.equal(h.state.pending.kind,'entry');
    assert.ok(h.state.messages.at(-1).reply_markup.keyboard);
  }
  const h=harness({pending:entry()});await h.photo();await h.send(null,{document:{file_id:'x'}});
  assert.equal(h.state.rows.length,0);assert.equal(h.state.requests.length,0);
});

test('wizard accepts grouped thousands and decimals without truncating the amount',async()=>{
  for(const [text,amount] of [['1 500 зарплата',1500],['12 345,67 зарплата',12345.67],['1\u00a0500 зарплата',1500],['1\u202f500.50 зарплата',1500.5],['+1 234 567,89 зарплата',1234567.89],['1500 зарплата',1500]]){
    const h=harness({pending:entry()});await h.send(text);
    assert.equal(h.state.rows[0]?.amount,amount,text);assert.equal(h.state.rows[0]?.description,'зарплата');assert.equal(h.state.pending,null);
  }
  for(const text of ['1 50 зарплата','12 34,67 зарплата','1234 567 зарплата','1 500 50 зарплата','1  500 зарплата','1 234,567 зарплата','-1 500 зарплата']){
    const h=harness({pending:entry()});await h.send(text);
    assert.equal(h.state.rows.length,0,text);assert.equal(h.state.pending.kind,'entry');
  }
});
test('image income uses today for missing dates and keeps mode after invalid dates, direction or retail receipts',async()=>{
  const h=harness();await h.send(kb.KB_BTN.income);await h.send(kb.KB_BTN.image);await h.photo();
  assert.equal(h.state.rows[0]?.type,'income');assert.equal(h.state.pending,null);
  const undated=harness({pending:entry('income','image'),ocr:receipt([{amount:10,type:'income',currency:'UAH',description:'Переказ',date:null}])});
  await undated.photo();assert.equal(undated.state.rows[0]?.type,'income');
  assert.equal(undated.state.rows[0]?.date,'2026-10-21');assert.equal(undated.state.pending,null);
  for(const ocr of [receipt([{amount:10,type:'income',currency:'UAH',description:'Переказ',date:'2026-02-30'}]),
    receipt([{amount:10,type:'income',currency:'UAH',description:'Переказ',date:'2026-10-22'}]),
    receipt([{amount:10,type:null,currency:'UAH',description:'Переказ',date:'2026-10-20'}]),
    {has_total:true,amount:150,items_sum:150,date:'2026-10-20',readable:'good'}]){
    const bad=harness({pending:entry('income','image'),ocr});await bad.photo();
    assert.equal(bad.state.rows.length,0);
    if(ocr.transactions?.[0]?.type==='income')assert.equal(bad.state.pending.kind,'receipt_date');
    else assert.equal(bad.state.pending.input,'image');
    assert.deepEqual(bad.state.messages.at(-1).reply_markup,kb.ENTRY_INPUT_KB);
  }
});

test('unreadable receipt date is asked only after automatic reread and resumed through webhook',async()=>{
  const ocr=receipt([{amount:321.45,type:'expense',currency:'UAH',description:'Тестова покупка',date_text:'нерозбірливо',bank:'oschad',time:'09:39'}]);
  const h=harness({ocr,accounts:[{id:13,name:'Ощадбанк',kind:'debit',bank:'oschad',active:true}]});
  await h.photo({update_id:80});assert.equal(h.state.requests.length,2);assert.equal(h.state.rows.length,0);assert.equal(h.state.pending.kind,'receipt_date');
  for(const invalid of ['/yes','31.02.2026','22.10.2026','не дата']){
    await h.send(invalid);assert.equal(h.state.rows.length,0);assert.equal(h.state.pending.kind,'receipt_date');
  }
  await h.send('20.10.2026');assert.equal(h.state.rows.length,1);assert.equal(h.state.pending,null);
  assert.equal(h.state.rows[0].date,'2026-10-20');assert.equal(h.state.rows[0].account_id,13);assert.equal(h.state.rows[0].source_id,'tg:80');
  assert.equal(h.state.requests.length,2);
  await h.photo({update_id:80});assert.equal(h.state.rows.length,1);assert.equal(h.state.requests.length,2);
});

test('date fallback cancellation, expiry and concurrent state preserve no-write behavior',async()=>{
  const ocr=receipt([{amount:10,type:'income',currency:'UAH',description:'Тестове надходження',date_text:'нерозбірливо'}]);
  const canceled=harness({ocr});await canceled.photo();await canceled.send('/no');
  assert.equal(canceled.state.pending,null);assert.equal(canceled.state.rows.length,0);
  const expired=harness({ocr});await expired.photo();expired.state.pending.expires='2000-01-01T00:00:00Z';await expired.send('20.10.2026');
  assert.equal(expired.state.pending,null);assert.equal(expired.state.rows.length,0);assert.match(expired.state.messages.at(-1).text,/Час уточнення минув/);
  const concurrent=harness({ocr});await concurrent.photo();concurrent.options.concurrentPending=entry('income','text');await concurrent.send('20.10.2026');
  assert.equal(concurrent.state.pending.kind,'entry');assert.equal(concurrent.state.rows.length,0);
});

test('date clarification inside income wizard preserves intended type and clears pending after saving',async()=>{
  const h=harness({pending:entry('income','image'),ocr:receipt([{amount:10,type:'income',currency:'UAH',description:'Тестове надходження',date_text:'нерозбірливо'}])});
  await h.photo();assert.equal(h.state.pending.kind,'receipt_date');assert.equal(h.state.rows.length,0);
  await h.send('2026-10-20');assert.equal(h.state.rows[0]?.type,'income');assert.equal(h.state.pending,null);
});

test('transient insert failure after date clarification can retry without rereading or rewriting dates',async()=>{
  for(const ocr of [receipt([{amount:10,type:'income',currency:'UAH',description:'Тестове надходження',date_text:'нерозбірливо'}]),
    {has_total:true,amount:10,items_sum:10,description:'Тестовий чек',date_text:'нерозбірливо',readable:'good'}]){
    const h=harness({ocr});await h.photo({update_id:80});h.options.insertError=true;await h.send('19.10.2026');
    assert.equal(h.state.rows.length,0);assert.equal(h.state.pending.kind,'receipt_date');
    h.options.insertError=false;await h.send('20.10.2026');
    assert.equal(h.state.rows[0]?.date,'2026-10-19');assert.equal(h.state.rows[0]?.source_id,'tg:80');assert.equal(h.state.pending,null);assert.equal(h.state.requests.length,2);
  }
});

test('positive screenshot refund is saved as income in Return category and shown with refund label',async()=>{
  const expense={id:900,type:'expense',amount:321.45,date:'2026-10-18',description:'Тестова покупка',account_id:13};
  const h=harness({rows:[expense],accounts:[{id:13,name:'Ощадбанк',kind:'debit',bank:'oschad',active:true}],
    refundCategories:[{id:104,name:'Повернення',is_income:true,user_id:'u'}],
    ocr:receipt([{amount:321.45,type:'income',currency:'UAH',description:'Тестова покупка',date:'2026-10-19',bank:'oschad'}])});
  await h.photo();const row=h.state.rows.at(-1);
  assert.equal(row.type,'income');assert.equal(row.category_id,104);assert.equal(row.auto_categorized,true);
  assert.equal(row.description,'Повернення: Тестова покупка');assert.deepEqual(h.state.rows[0],expense);
  assert.ok(h.state.messages.some(m=>m.text.startsWith('✅ Повернення: ')&&m.text.includes('Тестова покупка')));
  assert.ok(!h.state.messages.some(m=>m.text.includes('Повернення: Тестова покупка')));
  assert.equal(h.state.pending,null);
});

test('manual account selection classifies unresolved screenshot refund and respects manual category or concurrent edits',async()=>{
  for(const mode of ['uncategorized','auto','manual','concurrent','failure','text','canonical']){
    const h=harness({rows:[{id:900,type:'expense',amount:321.45,date:'2026-10-18',description:'Тестова покупка',account_id:13}],
      accounts:[{id:13,name:'Ощадбанк',kind:'debit',bank:'oschad',active:true}],
      refundCategories:[{id:104,name:'Повернення',is_income:true,user_id:'u'}],
      ocr:receipt([{amount:321.45,type:'income',currency:'UAH',description:'Тестова покупка',date:'2026-10-19',bank:null}])});
    await h.photo();const row=h.state.rows.at(-1);assert.equal(row.account_id,null);assert.equal(row.category_id,undefined);
    if(mode==='auto'||mode==='manual'){row.category_id=500;row.auto_categorized=mode==='auto';}
    if(mode==='concurrent')h.options.concurrentManualCategory=true;
    if(mode==='failure')h.options.refundUpdateError=true;
    if(mode==='text')row.receipt_url=null;
    if(mode==='canonical'){row.description='Повернення: Тестова покупка';row.category_id=104;row.auto_categorized=true;}
    await h.callback(`acc:${row.id}:13`);
    assert.equal(row.account_id,13,mode);assert.equal(row.type,'income');assert.equal(h.state.rows[0].type,'expense');
    if(['uncategorized','auto','canonical'].includes(mode)){
      assert.equal(row.category_id,104,mode);assert.equal(row.description,'Повернення: Тестова покупка');assert.match(h.state.edits.at(-1)?.text,/^✅ Повернення:/);
    }else{
      assert.equal(row.category_id,mode==='manual'?500:mode==='concurrent'?999:undefined,mode);
      assert.equal(row.description,'Тестова покупка',mode);assert.match(h.state.edits.at(-1)?.text,/^✅ Дохід:/);
    }
  }
});
test('storage state and insert failures retain wizard, expired or malformed entries never become expenses',async()=>{
  for(const option of ['profileReadError','profileWriteError','insertError']){
    const h=harness({[option]:true,pending:entry()});await h.send('150 кава');
    if(option!=='profileWriteError')assert.equal(h.state.rows.length,0);
    assert.equal(h.state.pending.kind,'entry');
  }
  for(const pending of [{...entry(),expires:'2000-01-01'}, {...entry(),type:'wrong'}, {...entry(),expires:'nonsense'}]){
    const h=harness({pending});await h.send('150 кава');assert.equal(h.state.rows.length,0);assert.equal(h.state.pending,null);
  }
});
test('menu, help and app leave no hidden entry; cancel failure cannot claim success',async()=>{
  for(const text of [kb.KB_BTN.menu,'/menu','меню','/start',kb.KB_BTN.help,kb.KB_BTN.app]){
    const h=harness({pending:entry()});await h.send(text);assert.equal(h.state.pending,null);assert.equal(h.state.rows.length,0);
  }
  const h=harness({pending:entry(),profileWriteError:true});await h.send(kb.KB_BTN.cancel);
  assert.ok(h.state.pending);assert.match(h.state.messages.at(-1).text,/Не вдалося/);
});
test('occupied financial pending cannot be overwritten and confirmation survives navigation',async()=>{
  const pending={amount:150,type:'income',description:'Дохід',date:'2026-10-21',source_id:'tg:99',expires:new Date(NOW+600000).toISOString()};
  for(const text of [kb.KB_BTN.income,kb.KB_BTN.expense,'+150 нове','/menu']){
    const h=harness({pending});await h.send(text);assert.deepEqual(h.state.pending,pending);assert.equal(h.state.rows.length,0);
  }
  const h=harness({pending});await h.photo();assert.deepEqual(h.state.pending,pending);assert.equal(h.state.requests.length,0);
});
test('Monobank matching income becomes confirmation and replay does not insert twice',async()=>{
  const h=harness({pending:entry(),rows:[{id:1,source:'mono',amount:150,type:'income',date:'2026-10-21'}]});
  await h.send('150 подарунок');assert.equal(h.state.pending.type,'income');assert.notEqual(h.state.pending.kind,'entry');assert.equal(h.state.rows.length,1);
  await h.send(kb.KB_BTN.yes);assert.equal(h.state.rows.length,2);assert.equal(h.state.pending,null);
  const replay=harness();await replay.send('+150 подарунок',{update_id:10});await replay.send('+150 подарунок',{update_id:10});assert.equal(replay.state.rows.length,1);
});
test('unauthorized messages perform no financial action',async()=>{
  const h=harness({unlinked:true});await h.send('+150 x',{from:{id:2},chat:{id:2,type:'private'}});
  await h.send('+150 x',{secret:'wrong'});assert.equal(h.state.rows.length,0);assert.equal(h.state.writes,0);
});

test('all navigation buttons preserve confirmations but clear entry and app uses an ordinary URL',async()=>{
  for(const key of ['balance','chart','budget','week','month','today','last','help','app','menu']){
    const h=harness({pending:entry()});await h.send(kb.KB_BTN[key]);
    assert.equal(h.state.pending,null,key);assert.equal(h.state.rows.length,0,key);
    if(key==='app')assert.equal(h.state.messages.at(-1).reply_markup.inline_keyboard[0][0].url,kb.APP_URL);
  }
  for(const cancel of [kb.KB_BTN.cancel,'/no','/cancel']){
    const h=harness({pending:entry()});await h.send(cancel);assert.equal(h.state.pending,null);
  }
  const start=harness();await start.send('/start');assert.deepEqual(start.state.messages.at(-1).reply_markup,kb.MAIN_KB);
});

test('today button and command show the finance day expenses and refresh the keyboard without writes',async()=>{
 for(const text of [kb.KB_BTN.today,'/today']){
  const rows=[{id:1,type:'expense',amount:1.25,date:'2026-11-01',description:'<Покупка>&'},
   {id:2,type:'expense',amount:10,date:'2026-10-31',description:'Вчора'},
   {id:3,type:'income',amount:100,date:'2026-11-01',description:'Дохід'},
   {id:4,type:'expense',amount:50,date:'2026-11-01',transfer_id:'pair',description:'Переказ'}];
  const h=harness({pending:entry('expense','image'),rows,reportToday:'2026-11-01'});await h.send(text);
  assert.equal(h.state.pending,null);assert.deepEqual(h.state.rows,rows);assert.deepEqual(h.state.reports,['finance']);
  const report=h.state.messages.find(m=>m.text.startsWith('🧾 Витрати за сьогодні'));
  assert.ok(report);assert.match(report.text,/01\.11\.2026/);assert.match(report.text,/1,25 ₴/);assert.match(report.text,/Операцій: 1/);
  assert.match(report.text,/&lt;Покупка&gt;&amp;/);assert.ok(!report.text.includes('Вчора')&&!report.text.includes('Переказ'));
  assert.equal(report.parse_mode,'HTML');assert.deepEqual(report.reply_markup,kb.MAIN_KB);
  assert.ok(!report.reply_markup.keyboard.flat().some(b=>b.text===kb.KB_BTN.month));
 }
});

test('today report preserves a financial confirmation and cannot record a new transaction',async()=>{
 const pending={amount:150,type:'income',description:'Дохід',date:'2026-10-21',source_id:'tg:99',expires:new Date(NOW+600000).toISOString()};
 for(const text of [kb.KB_BTN.today,'/today']){
  const h=harness({pending});await h.send(text);assert.deepEqual(h.state.pending,pending);
  assert.equal(h.state.rows.length,0);assert.equal(h.state.writes,0);assert.deepEqual(h.state.reports,['finance']);
  assert.match(h.state.messages.at(-1).text,/Сьогодні витрат ще немає/);
  assert.deepEqual(h.state.messages.at(-1).reply_markup.keyboard,[[{text:kb.KB_BTN.yes},{text:'Ні, не додавати'}]]);
  await h.send(kb.KB_BTN.yes);assert.equal(h.state.rows.length,1);assert.equal(h.state.pending,null);
 }
});

test('today report paces pages and retries a rate-limited page before advancing',async()=>{
 const pages=['🧾 Перша сторінка','🧾 Друга сторінка','🧾 Третя сторінка'];
 const ok={status:200,body:{ok:true}};
 const limited={status:429,body:{ok:false,error_code:429,parameters:{retry_after:2}}};
 const h=harness({todayPages:pages,reportResponses:[ok,limited,ok,ok]});await h.send('/today');
 assert.deepEqual(h.state.reportEvents,[pages[0],'pause:1000',pages[1],'pause:2000',pages[1],'pause:1000',pages[2]]);
 assert.deepEqual(h.state.delays,[1000,2000,1000]);assert.equal(h.state.writes,0);
 const single=harness({todayPages:[pages[0]]});await single.send('/today');
 assert.deepEqual(single.state.delays,[]);assert.deepEqual(single.state.reportEvents,[pages[0]]);
});

test('today report aborts after permanent or exhausted delivery failure and explains incomplete output',async()=>{
 const pages=['🧾 Перша сторінка','🧾 Друга сторінка','🧾 Третя сторінка'];
 const ok={status:200,body:{ok:true}},limited={status:429,body:{ok:false,error_code:429,parameters:{retry_after:1}}};
 for(const failures of [[{status:200,body:{ok:false,error_code:400}}],[{status:500,body:{ok:false}}],[{network:true}],
   [{status:429,body:{ok:false,parameters:{retry_after:11}}}],[limited,limited]]){
  const h=harness({todayPages:pages,reportResponses:[ok,...failures]});await h.send(kb.KB_BTN.today);
  assert.ok(!h.state.messages.some(m=>m.text===pages[2]));assert.equal(h.state.writes,0);
  const error=h.state.messages.at(-1);assert.match(error.text,/Звіт про витрати надіслано не повністю/);
  assert.deepEqual(error.reply_markup,kb.MAIN_KB);assert.ok(h.state.delays.every(ms=>ms>=1000&&ms<=10000));
  assert.equal(h.state.messages.filter(m=>m.text===pages[1]).length,failures.length);
 }
});

test('today delivery bounds page count and rejects oversized messages without silent truncation',async()=>{
 const pages=Array.from({length:60},(_,i)=>'🧾 Сторінка '+i);
 const h=harness({todayPages:pages});await h.send('/today');
 assert.equal(h.state.messages.filter(m=>m.text.startsWith('🧾')).length,50);
 assert.match(h.state.messages.at(-1).text,/не повністю/);assert.equal(h.state.writes,0);
 const invalid=harness({todayPages:['🧾 Нормальна','🧾'+'x'.repeat(4096),'🧾 Не надсилати']});await invalid.send('/today');
 assert.equal(invalid.state.messages.filter(m=>m.text.startsWith('🧾')).length,1);
 assert.match(invalid.state.messages.at(-1).text,/не повністю/);
});
test('expense images allow complete retail receipts and reject missing totals',async()=>{
  const h=harness({pending:entry('expense','image'),ocr:{has_total:true,amount:50,items_sum:50,date:'2026-10-20',readable:'good'}});
  await h.photo();assert.equal(h.state.rows[0]?.type,'expense');assert.equal(h.state.pending,null);
  for(const ocr of [{has_total:false,amount:null,items_sum:50,date:'2026-10-20',readable:'good'}]){
    const bad=harness({pending:entry('expense','image'),ocr});await bad.photo();assert.equal(bad.state.rows.length,0);assert.equal(bad.state.pending.kind,'entry');
  }
});

test('both image entry modes preserve visible directions in mixed and opposite-type bank screenshots',async()=>{
  const income=receipt().transactions[0];
  const expense={amount:20,type:'expense',currency:'UAH',description:'Кава',date:'2026-10-20'};
  for(const type of ['income','expense']){
    for(const transactions of [[income,expense],type==='income'?[expense]:[income]]){
      const h=harness({pending:entry(type,'image'),ocr:receipt(transactions)});await h.photo();
      assert.deepEqual(h.state.rows.map(r=>r.type),transactions.map(t=>t.type));
      assert.equal(h.state.pending,null);assert.deepEqual(h.state.events,['warning','insert']);
      const warning=h.state.messages.find(m=>m.text.startsWith('⚠️')).text;
      assert.match(warning,/Доходів: \d\. Витрат: \d/);
      assert.match(warning,transactions.length===2?/На скриншоті є доходи й витрати/:/Тип операцій визначено за зображенням/);
    }
  }
});

test('type and clipping warning is combined and failed delivery keeps image entry without inserts',async()=>{
  const ocr={...receipt(),omitted:[{reason:'clipped',description:'Обрізаний рядок'}]};
  const h=harness({pending:entry('expense','image'),ocr});await h.photo();
  const warnings=h.state.messages.filter(m=>m.text.startsWith('⚠️'));
  assert.equal(warnings.length,1);assert.match(warnings[0].text,/Обрізаних операцій пропущено: 1/);
  assert.match(warnings[0].text,/Доходів: 1\. Витрат: 0/);assert.deepEqual(h.state.events,['warning','insert']);
  for(const warningError of ['network','http','api']){
    const bad=harness({pending:entry('expense','image'),ocr,warningError});await bad.photo();
    assert.equal(bad.state.rows.length,0);assert.equal(bad.state.pending.input,'image');
    assert.deepEqual(bad.state.events,['warning']);
    assert.match(bad.state.messages.at(-1).text,/Нічого не записано/);
  }
});

test('image entry hint describes automatic row directions without a single-type restriction',async()=>{
  for(const type of ['income','expense']){
    const h=harness();await h.send(kb.KB_BTN[type]);await h.send(kb.KB_BTN.image);
    assert.match(h.state.messages.at(-1).text,/доходи й витрати визначу окремо за знаком/);
    assert.doesNotMatch(h.state.messages.at(-1).text,/лише доходи|лише витрати/);
  }
});

test('PNG and JPEG documents use the photo OCR path in direct and guided image entry',async()=>{
  for(const [mime_type,imageBytes] of [['image/png',[137,80,78,71,13,10,26,10]],['image/jpeg',[255,216,255,224]]]){
    for(const pending of [null,entry('income','image')]){
      const h=harness({pending,imageBytes});
      await h.send(null,{document:{file_id:'image-document',mime_type,file_size:1024}});
      assert.equal(h.state.rows.length,1);assert.equal(h.state.pending,null);
      assert.equal(h.state.requests[0].messages[0].content[0].source.media_type,mime_type);
    }
  }
});

test('unrelated documents and invalid or oversized image files never call OCR or change pending state',async()=>{
  for(const document of [{file_id:'pdf',mime_type:'application/pdf',file_size:1024},
    {file_id:'image',mime_type:'image/png',file_size:20*1024*1024+1},
    {file_id:'image',mime_type:'image/jpeg'},{file_id:'image',mime_type:'image/png',file_size:-1}]){
    const pending=entry('income','image');const h=harness({pending});await h.send(null,{document});
    assert.equal(h.state.rows.length,0);assert.equal(h.state.requests.length,0);assert.deepEqual(h.state.pending,pending);
    if(document.mime_type==='application/pdf')assert.deepEqual(h.state.messages.map(m=>m.text),[STATEMENT_FILE_REPLY]);
    else assert.match(h.state.messages.at(-1).text,/до 20 МБ/);
  }
});
// Файл виписки: дозволений чат отримує відповідь, чужий і груповий чат не отримують нічого
const STATEMENT_FILE_REPLY='Файли виписок поки не приймаю. Надішліть скриншот операцій із застосунку банку: розберу до 20 операцій за раз.';
test('statement file gets a short reply only in the allowed private chat',async()=>{
  const document={file_id:'statement',mime_type:'application/pdf',file_size:2048,file_name:'vypyska.pdf'};
  const own=harness();await own.send(null,{document});
  assert.deepEqual(own.state.messages.map(m=>m.text),[STATEMENT_FILE_REPLY]);
  assert.equal(own.state.rows.length,0);assert.equal(own.state.requests.length,0);assert.equal(own.state.writes,0);
  const stranger=harness({unlinked:true});await stranger.send(null,{document,from:{id:2},chat:{id:2,type:'private'}});
  const group=harness();await group.send(null,{document,chat:{id:-100,type:'group'}});
  const wrongSecret=harness();await wrongSecret.send(null,{document,secret:'wrong'});
  for(const h of [stranger,group,wrongSecret]){assert.equal(h.state.messages.length,0);assert.equal(h.state.rows.length,0);assert.equal(h.state.writes,0);}
});
test('OCR, storage and insert failures keep image mode with retry keyboard',async()=>{
  for(const option of ['ocrError','uploadError','insertError']){
    const h=harness({pending:entry('income','image'),[option]:true});await h.photo();
    assert.equal(h.state.rows.length,0);assert.equal(h.state.pending.input,'image');assert.deepEqual(h.state.messages.at(-1).reply_markup,kb.ENTRY_INPUT_KB);
  }
});
test('partial receipt CAS collision cannot overwrite a newer income confirmation',async()=>{
  const other={amount:5,type:'income',source_id:'tg:123',expires:new Date(NOW+600000).toISOString()};
  const h=harness({concurrentPending:other,ocr:{has_total:false,amount:null,items_sum:50,date:'2026-10-20',readable:'good'}});
  await h.photo();assert.deepEqual(h.state.pending,other);assert.equal(h.state.rows.length,0);
});
test('receipt continuation keeps confirmation buttons and supports confirmation without typed commands',async()=>{
  const options={ocr:{has_total:false,amount:null,items_sum:50,date:'2026-10-20',readable:'good'}};
  const h=harness(options);await h.photo();assert.equal(h.state.pending.kind,'receipt');
  assert.ok(h.state.messages.at(-1).reply_markup.keyboard.flat().some(b=>b.text===kb.KB_BTN.yes));
  await h.send(kb.KB_BTN.yes);assert.equal(h.state.rows.length,1);assert.equal(h.state.pending,null);
});
test('duplicate image update does not call OCR again or add another row',async()=>{
  const h=harness({pending:entry('income','image')});await h.photo({update_id:99});
  const initialRequests=h.state.requests.length;assert.equal(initialRequests,2);
  await h.photo({update_id:99});
  assert.equal(h.state.rows.length,1);assert.equal(h.state.requests.length,initialRequests);
});

const accounts=[{id:7,name:'Основна',kind:'debit',bank:'privat',is_salary:true,active:true,card_last4:'1234'},
  {id:8,name:'Резерв',kind:'debit',bank:'oschad',active:true,card_last4:'5678'}];
const accountChoices=h=>h.state.messages.flatMap(m=>m.reply_markup?.inline_keyboard?.flat()??[]).filter(b=>b.callback_data?.startsWith('acc:'));
test('automatic text keeps choices only for unknown, ambiguous or default-only accounts',async()=>{
  const explicit=harness({accounts});await explicit.send('150 кава приват');
  assert.equal(explicit.state.rows[0]?.account_id,7);assert.equal(accountChoices(explicit).length,0);
  for(const text of ['150 кава','+150 зарплата']){
    const h=harness({accounts});await h.send(text);assert.ok(accountChoices(h).length>0,text);
  }
  const ambiguous=harness({accounts:[...accounts,{...accounts[0],id:9,name:'Друга',card_last4:'9999'}]});
  await ambiguous.send('150 кава приват');assert.equal(ambiguous.state.rows[0]?.account_id,null);assert.ok(accountChoices(ambiguous).length>0);
});
test('automatic images suppress choices for unique OCR and caption accounts only',async()=>{
  for(const hint of [{bank:'privat'},{card_last4:'1234'},{bank:'privat',card_last4:'1234'}]){
    const h=harness({accounts,ocr:receipt([{...receipt().transactions[0],...hint}])});await h.photo();
    assert.equal(h.state.rows[0]?.account_id,7);assert.equal(accountChoices(h).length,0,JSON.stringify(hint));
  }
  const caption=harness({accounts});await caption.photo({caption:'ощад'});
  assert.equal(caption.state.rows[0]?.account_id,8);assert.equal(accountChoices(caption).length,0);
  const unknown=harness({accounts});await unknown.photo();assert.ok(accountChoices(unknown).length>0);
  const single=harness({accounts,ocr:{has_total:true,amount:50,items_sum:50,date:'2026-10-20',readable:'good',bank:'privat'}});
  await single.photo();assert.equal(accountChoices(single).length,0);
});
test('financial confirmation keeps resolved account and has contextual decline without removed buttons',async()=>{
  const h=harness({accounts,rows:[{id:1,source:'mono',amount:150,type:'income',date:'2026-10-21'}]});
  await h.send('+150 зарплата приват');assert.equal(h.state.pending.account_resolved,true);
  const labels=h.state.messages.at(-1).reply_markup.keyboard.flat().map(b=>b.text);
  assert.deepEqual(labels,[kb.KB_BTN.yes,'Ні, не додавати']);
  await h.send(kb.KB_BTN.yes);assert.equal(accountChoices(h).length,0);
  const decline=harness({pending:{amount:10,type:'income',expires:new Date(NOW+100000).toISOString()}});
  await decline.send('Ні, не додавати');assert.equal(decline.state.pending,null);assert.equal(decline.state.rows.length,0);
});
test('partial receipt preserves confident account through confirmation',async()=>{
  const h=harness({accounts,ocr:{has_total:false,amount:null,items_sum:50,date:'2026-10-20',readable:'good',bank:'privat'}});
  await h.photo();assert.equal(h.state.pending.account_resolved,true);
  await h.send(kb.KB_BTN.yes);assert.equal(h.state.rows[0]?.account_id,7);assert.equal(accountChoices(h).length,0);
});

test('automatic messages keep the keyboard as is, menu replies refresh the persistent keyboard',async()=>{
  for(const text of ['150 кава','150 кава приват','+150 зарплата',kb.KB_BTN.app]){
    const h=harness({accounts});await h.send(text);
    assert.ok(h.state.messages.length,text);
    assert.ok(h.state.messages.every(m=>!m.reply_markup?.keyboard),text);
  }
  const h=harness({accounts});await h.photo();assert.ok(h.state.messages.every(m=>!m.reply_markup?.keyboard));
  // v215 (власник: з ПК меню не видно): кожна відповідь меню несе постійну клавіатуру, щоб вона поверталась
  for(const text of ['/week','/month','/balance','/last','/cards','/installments','/payments','/operations',
    kb.KB_BTN.balance,kb.KB_BTN.last,kb.KB_BTN.week,kb.KB_BTN.cards,kb.KB_BTN.installments,kb.KB_BTN.payments,kb.KB_BTN.operations]){
    const menu=harness({accounts});await menu.send(text);
    assert.ok(menu.state.messages.length,text);
    assert.deepEqual(menu.state.messages.at(-1).reply_markup,kb.MAIN_KB,text);
  }
  const chart=harness();await chart.send(kb.KB_BTN.chart);assert.equal(chart.state.photos.length,1);
  assert.deepEqual(JSON.parse(chart.state.photos[0].get('reply_markup')),kb.MAIN_KB);
  const budget=harness();await budget.send(kb.KB_BTN.budget);assert.equal(budget.state.photos.length,1);
  assert.deepEqual(budget.state.messages.at(-1).reply_markup,kb.MAIN_KB);
  for(const text of ['/menu','/start',kb.KB_BTN.help]){
    const menu=harness();await menu.send(text);assert.deepEqual(menu.state.messages.at(-1).reply_markup,kb.MAIN_KB);
  }
  const sendPhotoCode=stripTypeScriptTypes(source.slice(source.indexOf('async function sendPhoto('),source.indexOf('async function withFinance(')));
  let form;
  const send=new Function('fetch','BOT_TOKEN',sendPhotoCode+';return sendPhoto;')(async(_,init)=>{form=init.body;return {ok:true}},'test');
  assert.equal(await send(1,new Uint8Array([1]),'Звіт','report.png'),true);
  assert.equal(form.has('reply_markup'),false);
});
test('confirmation completion restores report keyboard even for a known account',async()=>{
  const h=harness({accounts,rows:[{id:1,source:'mono',amount:150,type:'income',date:'2026-10-21'}]});
  await h.send('+150 зарплата приват');h.state.messages.length=0;
  await h.send(kb.KB_BTN.yes);
  assert.ok(h.state.messages.some(m=>JSON.stringify(m.reply_markup)===JSON.stringify(kb.MAIN_KB)));
  assert.equal(accountChoices(h).length,0);
  const ordinary=harness({accounts});await ordinary.send('150 кава приват');
  assert.ok(ordinary.state.messages.every(m=>!m.reply_markup?.keyboard));
  assert.equal(accountChoices(ordinary).length,0);
  assert.ok(ordinary.state.messages.flatMap(m=>m.reply_markup?.inline_keyboard?.flat()||[]).every(b=>/^(flpick|trf):/.test(b.callback_data||'')));
});

test('v215: Баланс шле лише основне, кожна кнопка розділу шле свій розділ статусу',async()=>{
 const sections={top:['Бюджет на початок періоду: 15 000 ₴','Власні кошти: 100 ₴','Баланс: 50 ₴'],cards:['Картки:','Картка: 100 ₴'],
  installments:['Розстрочки: 200 ₴','Ecoflow: 2 × 100 ₴ = 200 ₴'],due:['Найближчі платежі:','25.11 · Інтернет: 300 ₴'],unassigned:['⚠️ Без рахунку: 1 операція на 5 ₴.']};
 const expect={
  balance:sections.top.join('\n'),cards:sections.cards.join('\n'),installments:sections.installments.join('\n'),payments:sections.due.join('\n'),
  operations:['Останні операції:','21.10 · кава: -150,00 ₴','',...sections.unassigned].join('\n'),
 };
 for(const [key,text] of Object.entries(expect)){
  for(const input of [kb.KB_BTN[key],'/'+key]){
   const h=harness({sections});await h.send(input);
   const m=h.state.messages.at(-1);assert.equal(m.text,text,input);assert.deepEqual(m.reply_markup,kb.MAIN_KB,input);
   assert.equal(h.state.messages.length,1,input);
  }
 }
 const balance=harness({sections});await balance.send(kb.KB_BTN.balance);
 for(const part of ['Картки:','Розстрочки:','Найближчі платежі:','Останні операції:','Без рахунку'])assert.ok(!balance.state.messages[0].text.includes(part),part);
});

test('v215: порожні розділи і збої відповідають коротко й лишають клавіатуру',async()=>{
 const empty={top:['Баланс: 0 ₴'],cards:[],installments:[],due:[],unassigned:[]};
 const replies={cards:'Активних рахунків немає.',installments:'Розстрочок немає.',payments:'Найближчих обовʼязкових платежів немає.'};
 for(const [key,text] of Object.entries(replies)){
  const h=harness({sections:empty});await h.send(kb.KB_BTN[key]);assert.equal(h.state.messages.at(-1).text,text);assert.deepEqual(h.state.messages.at(-1).reply_markup,kb.MAIN_KB);
 }
 const none=harness({sections:empty,recent:[]});await none.send(kb.KB_BTN.operations);assert.equal(none.state.messages.at(-1).text,'Записів ще немає.');
 const onlyLost=harness({sections:{...empty,unassigned:['⚠️ Без рахунку: 1 операція на 5 ₴.']},recent:[]});await onlyLost.send('/operations');
 assert.equal(onlyLost.state.messages.at(-1).text,'⚠️ Без рахунку: 1 операція на 5 ₴.');
 const broken=harness({recent:null});await broken.send(kb.KB_BTN.operations);assert.equal(broken.state.messages.at(-1).text,'Не вдалося отримати список операцій.');
 for(const key of ['balance','cards','installments','payments','operations']){
  const h=harness({sectionsError:true});await h.send(kb.KB_BTN[key]);
  assert.equal(h.state.messages.at(-1).text,'Не вдалося завантажити фінансовий стан. Спробуйте ще раз.');assert.deepEqual(h.state.messages.at(-1).reply_markup,kb.MAIN_KB);
 }
});

test('v215: розділ під час незавершеного підтвердження не стирає «Так / Ні» і нічого не пише',async()=>{
 const pending={amount:150,type:'income',description:'Дохід',date:'2026-10-21',source_id:'tg:99',expires:new Date(NOW+600000).toISOString()};
 for(const key of ['balance','cards','installments','payments','operations','week','last']){
  const h=harness({pending});await h.send(kb.KB_BTN[key]);
  assert.deepEqual(h.state.pending,pending,key);assert.equal(h.state.rows.length,0,key);
  assert.deepEqual(h.state.messages.at(-1).reply_markup.keyboard,[[{text:kb.KB_BTN.yes},{text:'Ні, не додавати'}]],key);
 }
 const entryState=harness({pending:entry()});await entryState.send(kb.KB_BTN.cards);
 assert.equal(entryState.state.pending,null);assert.equal(entryState.state.messages.at(-1).text,'Картки:\nКартка: 1 ₴');
 // v233: розділи статусу містять таблиці <pre>, тому йдуть з parse_mode HTML
 assert.equal(entryState.state.messages.at(-1).parse_mode,'HTML');
});

test('v215: «Так / Ні» лишається лише для живого підтвердження, інакше меню повертає головну клавіатуру',async()=>{
 const live=new Date(NOW+600000).toISOString(),dead=new Date(NOW-60000).toISOString();
 const confirm=[[{text:kb.KB_BTN.yes},{text:'Ні, не додавати'}]];
 const income={amount:150,type:'income',description:'Дохід',date:'2026-10-21',source_id:'tg:99'};
 const part={kind:'receipt',parts:[{path:'p',update_id:1}],description:'Чек',date:'2026-10-21',items_sum:120};
 const cases=[
  ['прострочений схожий дохід',{...income,expires:dead},kb.KB_BTN.balance,kb.MAIN_KB.keyboard],
  ['вибір дати чека',{kind:'receipt_date',result:{},context:{},expires:live},kb.KB_BTN.cards,kb.MAIN_KB.keyboard],
  ['частина чека без суми позицій',{...part,items_sum:null,expires:live},kb.KB_BTN.payments,kb.MAIN_KB.keyboard],
  ['частина чека із сумою позицій',{...part,expires:live},kb.KB_BTN.installments,confirm],
  ['живий схожий дохід',{...income,expires:live},'/operations',confirm],
 ];
 for(const [name,pending,text,keyboard] of cases){
  const h=harness({pending});await h.send(text);
  assert.deepEqual(h.state.pending,pending,name);assert.equal(h.state.rows.length,0,name);
  assert.deepEqual(h.state.messages.at(-1).reply_markup.keyboard,keyboard,name);
 }
});

test('v215: «Інша сума»: бот чекає суму, наступне повідомлення записує виплату з нею, помилковий формат не пише',async()=>{
 const choice={kind:'salary',date:'2026-10-21',accountId:7,accountName:'Картка',amount:20000};
 const recordSalary=async(sb,u,today,kind,date,acc,existing,amount)=>({status:'saved',id:91,payout:{...choice,amount}});
 const h=harness({salaryOptions:async()=>({choices:[choice]}),recordSalary});
 await h.callback('salx:s:2026-10-21:7');
 assert.equal(h.state.pending.kind,'salary_amount');assert.deepEqual([h.state.pending.salary_kind,h.state.pending.date,h.state.pending.account_id],['s','2026-10-21',7]);
 assert.match(h.state.messages.at(-1).text,/Введіть фактичну суму: зарплата за 21\.10 · Картка/);
 await h.send('двадцять тисяч');assert.equal(h.state.salary,undefined);assert.equal(h.state.pending.kind,'salary_amount');
 assert.match(h.state.messages.at(-1).text,/лише суму/);
 await h.send('/yes');assert.equal(h.state.salary,undefined);assert.equal(h.state.rows.length,0);
 await h.send('19 876,54');
 assert.equal(h.state.pending,null);assert.deepEqual(h.state.salary,[['u','2026-10-21','salary','2026-10-21','7',undefined,19876.54]]);
 const done=h.state.messages.at(-1);assert.match(done.text.replace(/[  ]/g,' '),/^✅ Зарплата: 19 876,54 ₴ · Картка$/);
 assert.deepEqual(done.reply_markup,{inline_keyboard:[[{text:'✏️ Змінити суму',callback_data:'saled:91'}]]});
 // недоступна виплата не створює очікування
 const gone=harness({salaryOptions:async()=>({choices:[]})});await gone.callback('salx:s:2026-10-21:7');assert.equal(gone.state.pending,null);assert.equal(gone.state.messages.length,0);
 // чуже живе підтвердження не перезаписується
 const busyPending={amount:150,type:'income',description:'Дохід',date:'2026-10-21',source_id:'tg:99',expires:new Date(NOW+600000).toISOString()};
 const busy=harness({pending:busyPending,salaryOptions:async()=>({choices:[choice]})});await busy.callback('salx:s:2026-10-21:7');assert.deepEqual(busy.state.pending,busyPending);
});

test('v215: «Інша сума»: скасування, прострочення, неоднозначний дохід і повідомлення без запису',async()=>{
 const choice={kind:'advance',date:'2026-10-21',accountId:7,accountName:'Картка',amount:10000};
 const pending={kind:'salary_amount',salary_kind:'a',date:'2026-10-21',account_id:7,expires:new Date(NOW+600000).toISOString()};
 const cancel=harness({pending});await cancel.send('/no');assert.equal(cancel.state.pending,null);assert.equal(cancel.state.salary,undefined);
 const late=harness({pending:{...pending,expires:new Date(NOW-1000).toISOString()}});await late.send('9000');
 assert.equal(late.state.pending,null);assert.equal(late.state.salary,undefined);assert.match(late.state.messages.at(-1).text,/минув/);
 const nav=harness({pending});await nav.send(kb.KB_BTN.balance);assert.deepEqual(nav.state.pending,pending);assert.equal(nav.state.salary,undefined);
 const rows=[{id:5,date:'2026-10-20',amount:9000},{id:6,date:'2026-10-21',amount:9000}];
 const choose=harness({pending,recordSalary:async()=>({status:'choose',payout:choice,rows})});await choose.send('9000');
 assert.deepEqual(choose.state.messages.at(-1).reply_markup.inline_keyboard.map(r=>r[0].callback_data),['salv:a:2026-10-21:7:900000:5','salv:a:2026-10-21:7:900000:6']);
 const pick=harness({salaryOptions:async()=>({choices:[choice]}),recordSalary:async(sb,u,t,k,d,a,existing,amount)=>({status:'saved',id:existing,payout:{...choice,amount}})});
 await pick.callback('salv:a:2026-10-21:7:900000:6');assert.deepEqual(pick.state.salary,[['u','2026-10-21','advance','2026-10-21','7',6,9000]]);
 const waiting=harness({pending,recordSalary:async()=>({status:'awaiting'})});await waiting.send('9000');
 assert.equal(waiting.state.pending,null);assert.match(waiting.state.messages.at(-1).text,/Чекаємо надходження цієї суми з Monobank\. Нічого не записано\./);
});

test('v215: «Змінити суму» записаної виплати: лише свій дохід не з Monobank, нова сума через editSalaryAmount',async()=>{
 const rows=[{id:91,type:'income',amount:20000,source:'telegram',salary_payouts:[{transaction_id:91}]},{id:92,type:'income',amount:20000,source:'mono',salary_payouts:[{transaction_id:92}]},{id:93,type:'income',amount:5,source:'manual',salary_payouts:[]}];
 const h=harness({rows,editSalaryAmount:async(sb,u,tx,amount)=>({status:'saved',amount,old:20000})});
 await h.callback('saled:91');assert.deepEqual(h.state.pending&&[h.state.pending.kind,h.state.pending.tx_id],['salary_edit',91]);
 assert.match(h.state.messages.at(-1).text.replace(/[  ]/g,' '),/Зараз записано 20 000,00 ₴/);
 await h.send('21 500');assert.equal(h.state.pending,null);assert.deepEqual(h.state.salaryEdits,[['u',91,21500]]);
 const done=h.state.messages.at(-1);assert.match(done.text.replace(/[  ]/g,' '),/Суму виплати змінено: 20 000,00 ₴ → 21 500,00 ₴/);
 assert.deepEqual(done.reply_markup.inline_keyboard[0][0].callback_data,'saled:91');
 for(const id of [92,93,404]){const x=harness({rows});await x.callback('saled:'+id);assert.equal(x.state.pending,null,String(id));assert.equal(x.state.messages.length,0);}
 const failed=harness({pending:{kind:'salary_edit',tx_id:91,expires:new Date(NOW+600000).toISOString()},editSalaryAmount:async()=>{throw new Error('rpc')}});
 await failed.send('21500');assert.equal(failed.state.pending,null);assert.equal(failed.state.messages.at(-1).text,'Не вдалося записати суму. Спробуйте ще раз.');
});

test('v215: уже записана виплата веде до «Змінити суму», а збій поради не ламає збереження',async()=>{
 const choice={kind:'salary',date:'2026-10-21',accountId:7,accountName:'Картка',amount:20000};
 const already=async()=>({status:'already',id:91});
 const press=harness({salaryOptions:async()=>({choices:[choice]}),recordSalary:already});await press.callback('sal:s:2026-10-21:7');
 assert.deepEqual(press.state.messages.at(-1).reply_markup,{inline_keyboard:[[{text:'✏️ Змінити суму',callback_data:'saled:91'}]]});
 const typed=harness({pending:{kind:'salary_amount',salary_kind:'s',date:'2026-10-21',account_id:7,expires:new Date(NOW+600000).toISOString()},recordSalary:already});
 await typed.send('19000');assert.equal(typed.state.pending,null);assert.equal(typed.state.messages.length,1);
 assert.equal(typed.state.messages[0].reply_markup.inline_keyboard[0][0].callback_data,'saled:91');
 // «Інша сума» на вже записаній виплаті одразу просить виправлення записаного доходу
 const rows=[{id:91,type:'income',amount:20000,source:'telegram',salary_payouts:[{transaction_id:91}]}];
 const salaryPayouts=[{account_id:7,kind:'salary',due_date:'2026-10-21',transaction_id:91}];
 const other=harness({rows,salaryPayouts,salaryOptions:async()=>({choices:[choice]})});await other.callback('salx:s:2026-10-21:7');
 assert.deepEqual([other.state.pending?.kind,other.state.pending?.tx_id],['salary_edit',91]);assert.match(other.state.messages.at(-1).text,/Введіть правильну суму/);
 const fresh=harness({rows,salaryOptions:async()=>({choices:[choice]})});await fresh.callback('salx:s:2026-10-21:7');assert.equal(fresh.state.pending?.kind,'salary_amount');
 // збій поради після збереження: лише повідомлення про збережену виплату
 const saved=async(sb,u,t,k,d,a,e,amount)=>({status:'saved',id:91,payout:{...choice,amount}});
 const advice=harness({adviceError:true,recordSalary:saved,pending:{kind:'salary_amount',salary_kind:'s',date:'2026-10-21',account_id:7,expires:new Date(NOW+600000).toISOString()}});
 await advice.send('19000');assert.equal(advice.state.messages.length,1);assert.match(advice.state.messages[0].text,/^✅ Зарплата/);
});

// ---------- Голосові й питання своїми словами ----------
// Мовний сервіс (voiceOnline, voiceRun) і вибір моделі (askAgent) підмінені; розбір запису і мовлення справжні.
function voiceBindings(state,options,baseFetch){
  state.voice=[];state.voices=[];state.agent=[];
  return {
    parseVoiceEntry:options.voiceMods.parseVoiceEntry,toSpeech:options.voiceMods.toSpeech,esc:options.voiceMods.esc,
    voiceOnline:async()=>options.voiceOnline??true,
    voiceRun:async(sb,kind,input)=>{state.voice.push([kind,input]);return options.voiceRun?options.voiceRun(kind,input):null},
    askAgent:async(q)=>{state.agent.push(q);return options.agent?options.agent(q):{kind:'error'}},
    budgetAnswer:()=>'',formatSpending:()=>'',loadSpendingTxs:async()=>[],spendingModel:()=>({}),
    fetch:async(url,init)=>{
      if(url.includes('/sendVoice')){state.voices.push({caption:init.body.get('caption'),voice:init.body.get('voice')});return {ok:options.sendVoiceOk??true,status:200,text:async()=>''}}
      if(url.includes('/sendChatAction'))return {ok:true,text:async()=>''};
      return baseFetch(url,init);
    },
  };
}
async function voiceHarness(options={}){
  const url=f=>require('node:url').pathToFileURL(path.join(root,'_shared',f)).href;
  const [ve,sp,tb]=await Promise.all([import(url('voice-entry.ts')),import(url('uk-speech.ts')),import(url('bot-table.ts'))]);
  return harness({...options,voiceMods:{parseVoiceEntry:ve.parseVoiceEntry,toSpeech:sp.toSpeech,esc:tb.esc}});
}
const voiceMsg={voice:{file_id:'v1',duration:4,file_size:20000,mime_type:'audio/ogg'}};
const stt=text=>kind=>kind==='stt'?{text}:null;

test('голосове при вимкненому ноутбуці: чесна відповідь, нічого не розпізнається і не пишеться',async()=>{
  const h=await voiceHarness({voiceOnline:false});await h.send(null,voiceMsg);
  assert.match(h.state.messages.at(-1).text,/мовний сервіс на ноутбуці вимкнений/);
  assert.equal(h.state.voice.length,0);assert.equal(h.state.rows.length,0);assert.equal(h.state.pending,null);
});

test('голосовий запис: лише через «✅ Так, додати», після підтвердження одна операція',async()=>{
  const h=await voiceHarness({voiceRun:stt('500 гривень продукти.')});await h.send(null,voiceMsg);
  assert.equal(h.state.voice[0][0],'stt');assert.ok(h.state.voice[0][1].audio_b64.length>0);
  assert.equal(h.state.rows.length,0,'до підтвердження нічого не записано');
  assert.equal(h.state.pending.amount,500);assert.equal(h.state.pending.description,'продукти');assert.equal(h.state.pending.type,'expense');
  const ask=h.state.messages.at(-1);
  assert.ok(ask.text.startsWith('🎙 «500 гривень продукти.»\nДодати витрату'),ask.text);
  assert.equal(ask.reply_markup.keyboard[0][0].text,kb.KB_BTN.yes);
  await h.send(kb.KB_BTN.yes);
  assert.equal(h.state.rows.length,1);assert.equal(h.state.rows[0].amount,500);assert.equal(h.state.pending,null);
});

test('голосовий запис: тип з обраної кнопки, інша незавершена дія блокує запис',async()=>{
  const h=await voiceHarness({pending:entry('income','choose'),voiceRun:stt('2000 подарунок')});await h.send(null,voiceMsg);
  assert.equal(h.state.pending.type,'income');assert.equal(h.state.pending.amount,2000);
  const other={amount:1,type:'expense',description:'x',date:'2026-10-21',source_id:'tg:0',expires:new Date(NOW+600000).toISOString()};
  const b=await voiceHarness({pending:other,voiceRun:stt('300 аптека')});await b.send(null,voiceMsg);
  assert.match(b.state.messages.at(-1).text,/Спочатку підтвердьте або скасуйте/);assert.deepEqual(b.state.pending,other);
});

test('голосове питання: відповідь голосом з текстом у підписі, озвучується текст словами',async()=>{
  const answer='Продукти за жовтень: 8 200 ₴, 25 операцій.';
  const h=await voiceHarness({voiceRun:kind=>kind==='stt'?{text:'скільки витратили на продукти в жовтні'}:{audio_b64:'T2dnUw==',duration:4},
    agent:()=>({kind:'answer',text:answer,tools:['spending']})});
  await h.send(null,voiceMsg);
  assert.deepEqual(h.state.agent,['скільки витратили на продукти в жовтні']);
  const tts=h.state.voice.find(v=>v[0]==='tts');
  assert.equal(tts[1].text,'Продукти за жовтень: вісім тисяч двісті гривень, двадцять пʼять операцій.');
  assert.equal(h.state.voices.length,1);
  assert.equal(h.state.voices[0].caption,'🎙 «скільки витратили на продукти в жовтні»\n\n'+answer);
  assert.equal(h.state.rows.length,0);
});

test('озвучення не вдалось: та сама відповідь текстом; модель не зрозуміла: підказка без вигаданої відповіді',async()=>{
  const h=await voiceHarness({voiceRun:stt('що з картками'),agent:()=>({kind:'answer',text:'Картки: 1 ₴',tools:['balance:cards']})});
  await h.send(null,voiceMsg);
  assert.equal(h.state.voices.length,0);assert.equal(h.state.messages.at(-1).text,'🎙 «що з картками»\n\nКартки: 1 ₴');
  const n=await voiceHarness({voiceRun:stt('ну привіт'),agent:()=>({kind:'not_question'})});await n.send(null,voiceMsg);
  assert.match(n.state.messages.at(-1).text,/^🎙 «ну привіт»\nНе зрозумів/);
  const e=await voiceHarness({voiceRun:()=>null});await e.send(null,voiceMsg);
  assert.equal(e.state.messages.at(-1).text,'Не вдалося розпізнати голосове. Напишіть текстом.');
});

test('текстове питання: відповідь моделі-вибору, не питання і команди: довідка, незавершена дія не перехоплюється',async()=>{
  const h=await voiceHarness({agent:()=>({kind:'answer',text:'Бюджет періоду: 1 ₴',tools:['budget']})});
  await h.send('скільки лишилось на кафе?');
  assert.equal(h.state.messages.at(-1).text,'Бюджет періоду: 1 ₴');assert.deepEqual(h.state.agent,['скільки лишилось на кафе?']);
  const n=await voiceHarness({agent:()=>({kind:'not_question'})});await n.send('дякую');
  assert.match(n.state.messages.at(-1).text,/^Напишіть питання про гроші родини/);
  const f=await voiceHarness({agent:()=>({kind:'error'})});await f.send('скільки на кафе');
  assert.equal(f.state.messages.at(-1).text,'Не вдалося відповісти. Спробуйте ще раз або скористайтесь кнопками.');
  const c=await voiceHarness({agent:()=>({kind:'answer',text:'x'})});await c.send('/невідома');
  assert.equal(c.state.agent.length,0);
  const p=await voiceHarness({pending:entry(),agent:()=>({kind:'answer',text:'x'})});await p.send('скільки на кафе');
  assert.equal(p.state.agent.length,0,'крок введення не віддає текст моделі');
  const e=await voiceHarness();await e.send('150 кава');
  assert.equal(e.state.rows.length,1);assert.equal(e.state.agent.length,0,'запис текстом як і раніше без моделі');
  for(const q of ['10 листопада скільки витратили','2 тижні тому скільки на їжу','5 жовтня витрати','300 на кафе?']){
    const t=await voiceHarness({agent:()=>({kind:'answer',text:'Витрати: 1 ₴',tools:['spending']})});await t.send(q);
    assert.equal(t.state.rows.length,0,q+': число на початку питання не записується');assert.deepEqual(t.state.agent,[q]);
  }
  const d=await voiceHarness();await d.send('500 день народження Марії');
  assert.equal(d.state.rows.length,1,'«день народження» лишається записом');
});

test('голосове у фоні: EdgeRuntime.waitUntil викликається методом, відповідь приходить після завершення фонової задачі',async()=>{
  const rt={jobs:[],waitUntil(p){this.jobs.push(p)}};
  globalThis.EdgeRuntime=rt;
  try{
    const h=await voiceHarness({voiceRun:stt('що з картками'),agent:()=>({kind:'answer',text:'Картки: 1 ₴',tools:['balance:cards']})});
    await h.send(null,voiceMsg);
    assert.equal(rt.jobs.length,1,'голосове віддане у waitUntil');
    await Promise.all(rt.jobs);
    assert.equal(h.state.messages.at(-1).text,'🎙 «що з картками»\n\nКартки: 1 ₴');
  }finally{delete globalThis.EdgeRuntime}
});
