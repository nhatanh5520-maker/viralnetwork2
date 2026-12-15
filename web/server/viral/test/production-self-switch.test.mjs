import {test} from 'node:test';import assert from 'node:assert/strict';
import {initializeData,createRuntime} from '../runtime.mjs';
import {applyCommitPatch} from '../patch-commit.mjs';

const LC='7101',LR='7102',VJ='7103',VJ2='7104',ED='7105',CAM='7106',EMP='7107',DIR='7108',VJX='7109',ED2='7110',LM='7111';
function fixture(){
 const d=initializeData(),h=d.books.main.Employees[0];
 for(const [id,name,dept,job,role] of [[LC,'Lan Leader','Content','Leader Content','leader'],[LR,'Rin Leader','Content','Leader Content','leader'],[VJ,'Vy VJ','Content','VJ','employee'],[VJ2,'Vân VJ','Content','VJ','employee'],
  [ED,'Em Editor','Media','Editor','employee'],[ED2,'Ê Editor','Media','Editor','employee'],[CAM,'Cường Cam','Media','Cam-op quay phim','employee'],[EMP,'Nhân viên','Kinh doanh','Sales','employee'],[DIR,'Giám đốc','BGĐ','Giám đốc','director'],
  [VJX,'Xuân VJ','Content','VJ','employee'],[LM,'Minh Leader','Media','Leader Media','leader']])
  d.books.main.Employees.push(h.map(k=>({telegram_id:id,name,department:dept,job_title:job,role,active:'true'}[k]||'')));
 return d;
}
let seq=0;const rid=()=>'ps-request-'+String(++seq).padStart(8,'0');
function app(){
 let data=fixture();
 const as=who=>(method,...args)=>{const rt=createRuntime(data,{employeeId:who},{BOT_TOKEN:'t'});const out=rt.run(method,['supabase',...args]);data=rt.data;return out;};
 as(LC)('createV20Project','VN','Viral');
 return {as,get data(){return data;},set data(v){data=v;}};
}
const rows=(a,name)=>{const t=a.data.books.main[name]||[[]],h=t[0];return t.slice(1).map(r=>Object.fromEntries(h.map((k,i)=>[k,r[i]])));};
const row=(a,id)=>rows(a,'ProductionItems').find(r=>String(r.id)===String(id));
const notes=a=>rows(a,'Notifications').map(n=>({to:String(n.telegram_id),text:String(n.message)}));
const url=s=>'https://example.com/'+s;
/** An old-style task (no edit_mode) with an Editor, like every task created before "Người dựng". */
function oldTask(a,title='Task cũ',editors=[ED]){
 return a.as(LC)('createProductionItem',{project:'VN - Viral',title,brief:'b',vj_id:VJ,vj_ids:[VJ,VJ2],cam_id:CAM,editor_id:editors[0],editor_ids:editors,request_id:rid()}).item;
}
function handedOff(a,title,editors){
 const x=oldTask(a,title,editors);
 a.as(VJ)('saveProductionAsset',x.id,'script_url',url('s-'+x.id));a.as(VJ)('saveProductionAsset',x.id,'raw_url',url('raw-'+x.id));a.as(VJ)('saveProductionAsset',x.id,'voice_url',url('voice-'+x.id));
 a.as(VJ)('handoffProductionAssets',x.id);return x;
}
const editorTasks=(a,id)=>rows(a,'Tasks').filter(t=>String(t.id).startsWith('prod:'+id+':editor'));

test('old tasks stay "Chọn Editor"; phase is shown per task',()=>{
 const a=app(),x=oldTask(a);
 const item=a.as(LC)('productionPage',{}).items.find(i=>i.id===x.id);
 assert.equal(item.edit_mode,'editor');assert.equal(item.self_switch_phase,'not_handed');
 const y=handedOff(a,'Đã bàn giao');
 assert.equal(a.as(LC)('productionPage',{}).items.find(i=>i.id===y.id).self_switch_phase,'waiting','handoff alone is not "Editor đã nhận"');
 a.as(ED)('acceptEditorRaw',y.id);
 assert.equal(a.as(LC)('productionPage',{}).items.find(i=>i.id===y.id).self_switch_phase,'editing');
});

test('6b: task chưa bàn giao — Leader / người tạo chuyển ngay; Editor removed and told, VJ told; history kept',()=>{
 const a=app(),x=oldTask(a);
 for(const who of [VJ,EMP,ED,LM])assert.throws(()=>a.as(who)('convertToSelfEdit',x.id,{}),/Leader phụ trách hoặc người tạo/);
 assert.throws(()=>a.as(DIR)('convertToSelfEdit',x.id,{}),/Ban giám đốc/);
 const before=notes(a).length;
 const r=a.as(LC)('convertToSelfEdit',x.id,{});
 assert.equal(r.item.edit_mode,'self');assert.deepEqual([...r.item.editor_ids],[]);assert.equal(String(row(a,x.id).editor_id||''),'');
 assert.ok(editorTasks(a,x.id).every(t=>t.status==='cancelled'),'Editor work cancelled');
 const fresh=notes(a).slice(before);
 assert.ok(fresh.some(n=>n.to===ED&&/Task đã chuyển cho VJ tự dựng/.test(n.text)));
 assert.ok(fresh.some(n=>n.to===VJ&&/VJ TỰ DỰNG/.test(n.text)&&n.text.includes('Task cũ')));
 assert.equal(fresh.filter(n=>n.to===ED).length,1,'no extra "gỡ khỏi" message');
 const log=rows(a,'ProductionChangeLog').filter(l=>l.field==='self_switch');
 assert.equal(log.length,1);assert.equal(String(log[0].actor_id),LC);assert.ok(log[0].at);assert.match(log[0].before,/chưa bàn giao/);
 assert.throws(()=>a.as(LC)('convertToSelfEdit',x.id,{}),/đã là VJ tự dựng/);
 // The VJ finishes it the self-edit way.
 assert.equal(a.as(VJ)('completeSelfEditedProduction',x.id,{}).item.stage,'published');
 // The creator (not Leader) may convert too.
 const y=a.as(VJ)('createProductionItem',{project:'VN - Viral',title:'VJ tạo',brief:'b',vj_id:VJ,vj_ids:[VJ],editor_id:ED,editor_ids:[ED],request_id:rid()}).item;
 assert.equal(a.as(VJ)('convertToSelfEdit',y.id,{}).item.edit_mode,'self');
});

test('6b: Editor đang dựng — only the Leader, with a reason ("thu hồi bàn giao"); Raw/Voice kept',()=>{
 const a=app(),x=handedOff(a,'Đang dựng');a.as(ED)('setEditorProgress',x.id,30);
 for(const who of [VJ,VJ2])assert.throws(()=>a.as(who)('convertToSelfEdit',x.id,{}),/chỉ Leader/);
 assert.throws(()=>a.as(LC)('convertToSelfEdit',x.id,{}),/lý do/);
 const r=a.as(LC)('convertToSelfEdit',x.id,{reason:'Editor quá tải'});
 assert.equal(r.item.edit_mode,'self');assert.equal(r.item.stage,'shoot','back to VJ working');
 const s=row(a,x.id);assert.equal(s.raw_url,url('raw-'+x.id));assert.equal(s.voice_url,url('voice-'+x.id));assert.equal(String(s.editor_handoff_at||''),'');
 assert.equal(s.self_switch_reason,'Editor quá tải');assert.equal(s.self_switch_phase,'editing');
 assert.ok(notes(a).some(n=>n.to===ED&&/THU HỒI BÀN GIAO/.test(n.text)&&n.text.includes('Editor quá tải')));
 assert.match(rows(a,'ProductionChangeLog').find(l=>l.field==='self_switch').note,/Thu hồi bàn giao: Editor quá tải/);
 assert.throws(()=>a.as(ED)('setEditorProgress',x.id,40),/Task vừa được Lan Leader chuyển/);
 assert.equal(a.as(VJ)('completeSelfEditedProduction',x.id,{}).item.stage,'published');
});

test('6b: task đã hoàn thành / đã đăng bị từ chối',()=>{
 const a=app(),x=handedOff(a,'Đã đăng');
 a.as(ED)('saveProductionAsset',x.id,'final_url',url('final'));a.as(ED)('completeProductionFinal',x.id);
 assert.throws(()=>a.as(LC)('convertToSelfEdit',x.id,{reason:'thử'}),/đã hoàn thành/);
 a.as(LC)('setProductionPublished',x.id,true);assert.equal(row(a,x.id).stage,'published');
 assert.throws(()=>a.as(LC)('convertToSelfEdit',x.id,{reason:'thử'}),/đã hoàn thành \/ đã đăng/);
});

test('6c: VJ tự nhận lại task "chờ Editor nhận"; Editor and Leader told; Raw kept; Editor can no longer accept',()=>{
 const a=app(),x=handedOff(a,'Chờ nhận');
 assert.throws(()=>a.as(VJX)('convertToSelfEdit',x.id,{}),/VJ phụ trách/,'VJ outside the VJ team');
 const before=notes(a).length;
 const r=a.as(VJ2)('convertToSelfEdit',x.id,{expected_phase:'waiting'});
 assert.equal(r.item.edit_mode,'self');assert.equal(r.item.stage,'shoot');assert.deepEqual([...r.item.editor_ids],[]);
 assert.equal(row(a,x.id).raw_url,url('raw-'+x.id),'Raw link kept');assert.equal(row(a,x.id).voice_url,url('voice-'+x.id));
 const fresh=notes(a).slice(before);
 assert.ok(fresh.some(n=>n.to===ED&&n.text.includes('Vân VJ đã nhận lại Chờ nhận để tự dựng, bạn không cần nhận Raw nữa')));
 assert.ok(fresh.some(n=>n.to===LC&&/chờ Editor nhận/i.test(n.text))&&fresh.some(n=>n.to===LR),'Leaders of the department');
 assert.equal(fresh.filter(n=>n.to===ED).length,1);
 assert.throws(()=>a.as(ED)('acceptEditorRaw',x.id),/Task vừa được Vân VJ nhận lại/);
 assert.equal(a.as(VJ)('completeSelfEditedProduction',x.id,{}).item.stage,'published');
 // The 12h "bàn giao tư liệu" reminder does not come back for the converted task.
 const rt=createRuntime(a.data,null,{BOT_TOKEN:'t'});rt.run('v16Scheduler',[],true);a.data=rt.data;
 assert.ok(!notes(a).some(n=>/BÀN GIAO TƯ LIỆU/.test(n.text)&&n.text.includes('Chờ nhận')));
});

test('6c: VJ cannot take back a task the Editor is editing',()=>{
 const a=app(),x=handedOff(a,'Editor nhận rồi');a.as(ED)('acceptEditorRaw',x.id);
 assert.throws(()=>a.as(VJ)('convertToSelfEdit',x.id,{}),/vừa được Em Editor nhận/);
 const y=handedOff(a,'Có Final nháp');a.as(ED)('saveProductionAsset',y.id,'final_url',url('draft'));
 assert.throws(()=>a.as(VJ)('convertToSelfEdit',y.id,{}),/chỉ Leader/);
 assert.equal(row(a,x.id).edit_mode||'','');
});

test('6c: Editor accepts and VJ converts at the same moment — exactly one wins',()=>{
 const a=app(),x=handedOff(a,'Tranh chấp');const base=structuredClone(a.data);
 const db={state:structuredClone(base),version:1,log:[]};
 const attempt=(who,method,...args)=>{const rt=createRuntime(structuredClone(db.state),{employeeId:who},{BOT_TOKEN:'t'});const from=db.version,snapshot=structuredClone(db.state);let out,error;try{out=rt.run(method,['supabase',...args]);}catch(e){error=e;}
  if(error)return {error};const ch=rt.changes(snapshot,{});const saved=applyCommitPatch(db,{expected_version:from,read_keys:ch.reads,write_keys:ch.writes,patches:ch.patches,outbox_done:ch.outboxDone});
  if(saved){db.state=saved.state;db.version=saved.version;db.log.push({version:saved.version,keys:saved.keys});}return {out,saved:!!saved};};
 // Both start from the same snapshot.
 const rtE=createRuntime(structuredClone(base),{employeeId:ED},{BOT_TOKEN:'t'}),rtV=createRuntime(structuredClone(base),{employeeId:VJ},{BOT_TOKEN:'t'});
 rtE.run('acceptEditorRaw',['supabase',x.id]);rtV.run('convertToSelfEdit',['supabase',x.id,{expected_phase:'waiting'}]);
 const commit=rt=>{const ch=rt.changes(base,{});const saved=applyCommitPatch(db,{expected_version:1,read_keys:ch.reads,write_keys:ch.writes,patches:ch.patches,outbox_done:ch.outboxDone});if(saved){db.state=saved.state;db.version=saved.version;db.log.push({version:saved.version,keys:saved.keys});}return !!saved;};
 assert.equal(commit(rtE),true,'Editor first');
 assert.equal(commit(rtV),false,'the VJ write on the old snapshot is rejected');
 // The server retries the VJ request on fresh data: it now loses with a clear message.
 const retry=attempt(VJ,'convertToSelfEdit',x.id,{expected_phase:'waiting'});
 assert.match(String(retry.error?.message),/Task vừa được Em Editor nhận/);
 const t=db.state.books.main.ProductionItems,h=t[0],r=t.find(r=>String(r[0])===String(x.id));
 assert.equal(String(r[h.indexOf('editor_accepted_by')]),ED);assert.notEqual(String(r[h.indexOf('edit_mode')]||''),'self');
 // The other order: VJ first, then the Editor loses.
 const b=app(),y=handedOff(b,'Tranh chấp 2');
 b.as(VJ)('convertToSelfEdit',y.id,{expected_phase:'waiting'});
 assert.throws(()=>b.as(ED)('acceptEditorRaw',y.id),/Task vừa được Vy VJ nhận lại/);
});

test('bulk: list, filters, waiting sorted longest first; skips invalid tasks; one grouped message per person',()=>{
 const a=app();
 const none=a.as(LC)('createProductionItem',{project:'VN - Viral',title:'Chưa Editor',brief:'b',vj_id:VJ,vj_ids:[VJ],editor_id:ED,editor_ids:[ED],request_id:rid()}).item;
 a.as(LC)('setProductionEditMode',none.id,{edit_mode:'editor',editor_ids:[ED]});
 const fresh=oldTask(a,'Chưa bàn giao'),w1=handedOff(a,'Chờ lâu'),w2=handedOff(a,'Chờ mới'),ed=handedOff(a,'Đang dựng');a.as(ED)('acceptEditorRaw',ed.id);
 const done=handedOff(a,'Xong');a.as(ED)('saveProductionAsset',done.id,'final_url',url('f'));a.as(ED)('completeProductionFinal',done.id);
 const self=a.as(LC)('createProductionItem',{project:'VN - Viral',title:'Tự dựng sẵn',brief:'b',vj_id:VJ,vj_ids:[VJ],edit_mode:'self',request_id:rid()}).item;
 // w1 was handed off 5 days ago.
 const t=a.data.books.main.ProductionItems,h=t[0];t.find(r=>String(r[0])===w1.id)[h.indexOf('editor_handoff_at')]=new Date(Date.now()-5*86400000).toISOString();
 for(const who of [VJ,ED,EMP])assert.throws(()=>a.as(who)('selfSwitchCandidates',{}),/Leader hoặc Ban giám đốc/);
 const list=a.as(LC)('selfSwitchCandidates',{});
 assert.deepEqual([...list.items.slice(0,2).map(i=>i.title)],['Chờ lâu','Chờ mới'],'waiting first, longest first');
 assert.equal(list.items[0].waiting_days,5);assert.equal(list.items[0].phase_label,'Chờ Editor nhận');
 assert.ok(!list.items.some(i=>['Xong','Tự dựng sẵn'].includes(i.title)));
 assert.deepEqual([...a.as(LC)('selfSwitchCandidates',{phase:'editing'}).items.map(i=>i.title)],['Đang dựng']);
 assert.deepEqual([...a.as(LC)('selfSwitchCandidates',{vj:VJ2}).items.map(i=>i.title)].sort(),['Chưa bàn giao','Chờ lâu','Chờ mới','Đang dựng'].sort());
 assert.equal(a.as(LC)('selfSwitchCandidates',{project:'Khác'}).items.length,0);
 assert.equal(a.as(DIR)('selfSwitchCandidates',{}).can_convert,false,'Ban giám đốc: view only');
 assert.equal(a.as(LM)('selfSwitchCandidates',{}).items.length,0,'other department');
 assert.throws(()=>a.as(VJ)('convertToSelfEditBatch',{ids:[fresh.id]}),/Chỉ Leader/);
 // Without a reason the task "Editor đang dựng" is skipped; the finished and self ones too.
 const before=notes(a).length;
 const r=a.as(LC)('convertToSelfEditBatch',{ids:[fresh.id,w1.id,w2.id,ed.id,done.id,self.id,'khong-co']});
 assert.deepEqual([...r.converted.map(c=>c.title)].sort(),['Chưa bàn giao','Chờ lâu','Chờ mới'].sort());
 const why=Object.fromEntries(r.skipped.map(s=>[s.title,s.reason]));
 assert.match(why['Đang dựng'],/lý do/);assert.match(why['Xong'],/đã hoàn thành/);assert.match(why['Tự dựng sẵn'],/đã là VJ tự dựng/);assert.match(why['khong-co'],/Không tìm thấy/);
 const msgs=notes(a).slice(before);
 for(const who of [ED,VJ,VJ2,LR])assert.equal(msgs.filter(n=>n.to===who).length,1,'one grouped message for '+who);
 const vjMsg=msgs.find(n=>n.to===VJ).text;for(const title of ['Chưa bàn giao','Chờ lâu','Chờ mới'])assert.ok(vjMsg.includes(title));
 assert.ok(!msgs.some(n=>n.to===LC),'not the actor');
 // With a shared reason the editing task goes too.
 const r2=a.as(LC)('convertToSelfEditBatch',{ids:[ed.id],reason:'Dồn việc cho VJ'});
 assert.equal(r2.converted.length,1);assert.equal(row(a,ed.id).self_switch_reason,'Dồn việc cho VJ');
 assert.equal(rows(a,'ProductionChangeLog').filter(l=>l.field==='self_switch').length,4);
 // A row the screen showed as "Chờ Editor nhận" but the Editor accepted meanwhile is skipped with the reason.
 const w3=handedOff(a,'Vừa nhận');a.as(ED)('acceptEditorRaw',w3.id);
 const r3=a.as(LC)('convertToSelfEditBatch',{ids:[w3.id],reason:'x y z',expected:{[w3.id]:'waiting'}});
 assert.equal(r3.converted.length,0);assert.match(r3.skipped[0].reason,/vừa được Em Editor nhận/);
});
