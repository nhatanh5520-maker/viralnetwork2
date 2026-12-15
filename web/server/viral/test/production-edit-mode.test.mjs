import {test} from 'node:test';import assert from 'node:assert/strict';
import {initializeData,createRuntime} from '../runtime.mjs';

const LC='7001',LR='7002',VJ='7003',VJ2='7004',ED='7005',CAM='7006',EMP='7007',DIR='7008';
function fixture(){
 const d=initializeData(),h=d.books.main.Employees[0];
 for(const [id,name,dept,job,role] of [[LC,'Lan Leader','Content','Leader Content','leader'],[LR,'Rin Leader','Content','Leader Content','leader'],[VJ,'Vy VJ','Content','VJ','employee'],[VJ2,'Vân VJ','Content','VJ','employee'],
  [ED,'Em Editor','Media','Editor','employee'],[CAM,'Cường Cam','Media','Cam-op quay phim','employee'],[EMP,'Nhân viên','Kinh doanh','Sales','employee'],[DIR,'Giám đốc','BGĐ','Giám đốc','director']])
  d.books.main.Employees.push(h.map(k=>({telegram_id:id,name,department:dept,job_title:job,role,active:'true'}[k]||'')));
 return d;
}
let seq=0;const rid=()=>'pe-request-'+String(++seq).padStart(8,'0');
function app(){
 let data=fixture();
 const as=who=>(method,...args)=>{const rt=createRuntime(data,{employeeId:who},{BOT_TOKEN:'t'});const out=rt.run(method,['supabase',...args]);data=rt.data;return out;};
 as(LC)('createV20Project','VN','Viral');
 return {as,get data(){return data;},set data(v){data=v;}};
}
const base=(over={})=>({project:'VN - Viral',title:'Vlog chợ Hàn',brief:'Quay chợ',vj_id:VJ,vj_ids:[VJ,VJ2],cam_id:CAM,edit_mode:'self',request_id:rid(),...over});
const rows=(a,name)=>{const t=a.data.books.main[name]||[[]],h=t[0];return t.slice(1).map(r=>Object.fromEntries(h.map((k,i)=>[k,r[i]])));};
const row=(a,id)=>rows(a,'ProductionItems').find(r=>String(r.id)===String(id));
const notes=a=>rows(a,'Notifications').map(n=>({to:String(n.telegram_id),text:String(n.message)}));
const url=s=>'https://example.com/'+s;
const month=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit'}).format(new Date());

test('default "VJ tự dựng": no Editor needed; "Chọn Editor" requires one',()=>{
 const a=app(),x=a.as(LC)('createProductionItem',base({editor_ids:[ED]})).item;
 assert.equal(x.edit_mode,'self');assert.deepEqual([...x.editor_ids],[],'Editor ignored for a self-edited task');
 assert.ok(!rows(a,'Tasks').some(t=>String(t.assignee_id)===ED),'no Editor work');
 assert.throws(()=>a.as(LC)('createProductionItem',base({edit_mode:'editor',title:'Có Editor'})),/chọn Editor/);
 const y=a.as(LC)('createProductionItem',base({edit_mode:'editor',title:'Có Editor',editor_id:ED,editor_ids:[ED]})).item;
 assert.equal(y.edit_mode,'editor');assert.deepEqual([...y.editor_ids],[ED]);
 assert.throws(()=>a.as(LC)('createProductionItem',base({edit_mode:'both'})),/VJ tự dựng/);
});

test('VJ completes: published like publishProduction, VJ gets the edit credit, creator and Leaders are told',()=>{
 const a=app(),x=a.as(LC)('createProductionItem',base({script_review:'none'})).item;
 for(const who of [EMP,LC,ED,CAM])assert.throws(()=>a.as(who)('completeSelfEditedProduction',x.id,{}),/VJ phụ trách/);
 assert.throws(()=>a.as(VJ)('handoffProductionAssets',x.id),/không bàn giao cho Editor/);
 const r=a.as(VJ2)('completeSelfEditedProduction',x.id,{link:'https://www.tiktok.com/@viral/video/1',note:'Đăng 19h'});
 assert.equal(r.item.stage,'published');
 const s=row(a,x.id);assert.ok(s.published_at);assert.equal(String(s.published_by),VJ2);assert.equal(s.published_status,'published');
 assert.equal(s.tiktok_url,'https://www.tiktok.com/@viral/video/1');assert.equal(String(s.final_url||''),'','no fake Final link is stored');
 assert.equal(String(s.self_completed_by),VJ2);assert.equal(s.self_completed_note,'Đăng 19h');
 const events=JSON.parse(s.performance_milestones);assert.deepEqual([...events.edit.ids].sort(),[VJ,VJ2].sort());
 assert.ok(notes(a).some(n=>n.to===LC&&n.text.includes('Vân VJ đã hoàn thành Vlog chợ Hàn')));
 assert.ok(notes(a).some(n=>n.to===LR&&n.text.includes('đã hoàn thành')),'Leaders of the department');
 assert.equal(a.as(VJ)('completeSelfEditedProduction',x.id,{}).item.stage,'published','idempotent');
 // Performance: the edit counts for the VJ team, never for an Editor.
 const perf=a.as(LC)('personnelPerformance',month());
 const edits=id=>perf.results.find(p=>p.id===id)?.counts.edit||0;
 assert.equal(edits(VJ),1);assert.equal(edits(VJ2),1);assert.equal(edits(ED),0);
 assert.equal(rows(a,'ProductionChangeLog').filter(l=>l.field==='self_edit').length,1);
});

test('a chosen script reviewer blocks Hoàn thành until approved; facebook links land in facebook_url',()=>{
 const a=app(),x=a.as(LC)('createProductionItem',base({script_review:'reviewer',script_reviewer_id:LR})).item;
 assert.throws(()=>a.as(VJ)('completeSelfEditedProduction',x.id,{}),/Cần duyệt kịch bản trước khi hoàn thành/);
 a.as(VJ)('saveProductionAsset',x.id,'script_url',url('s'));
 assert.throws(()=>a.as(VJ)('completeSelfEditedProduction',x.id,{}),/Cần duyệt kịch bản/);
 a.as(LR)('decideScriptReview',x.id,'approve','',url('s'));
 a.as(VJ)('completeSelfEditedProduction',x.id,{link:'https://www.facebook.com/viral/videos/2'});
 assert.equal(row(a,x.id).facebook_url,'https://www.facebook.com/viral/videos/2');
 assert.throws(()=>a.as(VJ)('completeSelfEditedProduction',x.id,{link:'http://insecure'}),/https/);
});

test('Leader reopens with a reason; the VJ cannot reopen or unpublish; history kept',()=>{
 const a=app(),x=a.as(LC)('createProductionItem',base()).item;
 assert.throws(()=>a.as(LC)('reopenSelfEditedProduction',x.id,'Sửa'),/chưa hoàn thành/);
 a.as(VJ)('completeSelfEditedProduction',x.id,{});
 assert.throws(()=>a.as(VJ)('reopenSelfEditedProduction',x.id,'Muốn sửa'),/Leader phụ trách/);
 assert.throws(()=>a.as(VJ)('setProductionPublished',x.id,false),/Leader phụ trách/);
 assert.throws(()=>a.as(LC)('reopenSelfEditedProduction',x.id,''),/lý do/);
 assert.throws(()=>a.as(DIR)('reopenSelfEditedProduction',x.id,'Sai logo'),/Ban giám đốc/);
 const r=a.as(LC)('reopenSelfEditedProduction',x.id,'Sai logo cuối video');
 assert.equal(r.item.stage,'shoot');const s=row(a,x.id);assert.equal(String(s.published_at||''),'');assert.equal(String(s.final_delivery_status||''),'');
 assert.ok(notes(a).some(n=>n.to===VJ&&/MỞ LẠI/.test(n.text)&&n.text.includes('Sai logo cuối video')));
 assert.deepEqual(rows(a,'ProductionChangeLog').filter(l=>l.field==='self_edit').map(l=>[l.after,l.note]),[['Hoàn thành',''],['Mở lại','Sai logo cuối video']]);
 a.as(VJ)('completeSelfEditedProduction',x.id,{});assert.equal(row(a,x.id).stage,'published','can be completed again');
});

test('switching Người dựng: Editor required; not after handoff or completion; assignment notices as usual',()=>{
 const a=app(),x=a.as(LC)('createProductionItem',base()).item;
 assert.throws(()=>a.as(LC)('setProductionEditMode',x.id,{edit_mode:'editor'}),/chọn Editor/);
 for(const who of [VJ,EMP])assert.throws(()=>a.as(who)('setProductionEditMode',x.id,{edit_mode:'editor',editor_ids:[ED]}),/người tạo task hoặc Leader/);
 const r=a.as(LC)('setProductionEditMode',x.id,{edit_mode:'editor',editor_ids:[ED]});
 assert.equal(r.item.edit_mode,'editor');assert.deepEqual([...r.item.editor_ids],[ED]);assert.equal(String(row(a,x.id).cam_id),CAM,'other assignment kept');
 assert.ok(notes(a).some(n=>n.to===ED&&/PHÂN CÔNG SẢN XUẤT/.test(n.text)),'Editor gets the usual assignment message');
 assert.ok(rows(a,'Tasks').some(t=>String(t.assignee_id)===ED));
 const back=a.as(LC)('setProductionEditMode',x.id,{edit_mode:'self'});assert.equal(back.item.edit_mode,'self');assert.deepEqual([...back.item.editor_ids],[]);
 assert.deepEqual(rows(a,'ProductionChangeLog').filter(l=>l.field==='edit_mode').map(l=>l.after),['Editor: Em Editor','VJ tự dựng']);
 // Handed off → locked.
 a.as(LC)('setProductionEditMode',x.id,{edit_mode:'editor',editor_ids:[ED]});
 a.as(VJ)('saveProductionAsset',x.id,'script_url',url('s'));a.as(VJ)('saveProductionAsset',x.id,'raw_url',url('raw'));a.as(VJ)('handoffProductionAssets',x.id);
 assert.throws(()=>a.as(LC)('setProductionEditMode',x.id,{edit_mode:'self'}),/đã bàn giao cho Editor/);
 // Completed → locked.
 const y=a.as(LC)('createProductionItem',base({title:'Xong'})).item;a.as(VJ)('completeSelfEditedProduction',y.id,{});
 assert.throws(()=>a.as(LC)('setProductionEditMode',y.id,{edit_mode:'editor',editor_ids:[ED]}),/đã hoàn thành/);
 // Giving an Editor in the normal assignment form also switches the mode.
 const z=a.as(LC)('createProductionItem',base({title:'Giao qua form'})).item;
 assert.equal(a.as(LC)('assignProduction',z.id,{vj_id:VJ,vj_ids:[VJ],editor_ids:[ED],cam_id:CAM}).item.edit_mode,'editor');
});

test('old tasks (no edit_mode) keep the Editor flow; filter "Người dựng" works',()=>{
 const a=app();
 const old=a.as(LC)('createProductionItem',{project:'VN - Viral',title:'Task cũ',brief:'b',vj_id:VJ,vj_ids:[VJ],editor_id:ED,editor_ids:[ED],request_id:rid()}).item;
 assert.equal(old.edit_mode,'editor');assert.equal(String(row(a,old.id).edit_mode||''),'','nothing written for old-style rows');
 assert.throws(()=>a.as(VJ)('completeSelfEditedProduction',old.id,{}),/Chỉ task "VJ tự dựng"/);
 a.as(VJ)('saveProductionAsset',old.id,'script_url',url('s'));a.as(VJ)('saveProductionAsset',old.id,'raw_url',url('raw'));a.as(VJ)('handoffProductionAssets',old.id);
 a.as(ED)('saveProductionAsset',old.id,'final_url',url('final'));a.as(ED)('completeProductionFinal',old.id);
 assert.equal(row(a,old.id).stage,'ready','Editor flow unchanged');
 a.as(LC)('createProductionItem',base({title:'Tự dựng'}));
 const list=m=>a.as(LC)('productionPage',{editMode:m}).items.map(i=>i.title).sort();
 assert.deepEqual([...list('self')],['Tự dựng']);assert.deepEqual([...list('editor')],['Task cũ']);assert.equal(list('').length,2);
 assert.throws(()=>a.as(LC)('productionPage',{editMode:'x'}),/Người dựng không hợp lệ/);
});

test('self-edited tasks cannot be moved to the Editor step by any path',()=>{
 const a=app(),x=a.as(LC)('createProductionItem',base()).item;
 a.as(VJ)('saveProductionAsset',x.id,'script_url',url('s'));a.as(VJ)('saveProductionAsset',x.id,'raw_url',url('raw'));
 assert.throws(()=>a.as(VJ)('advanceProduction',x.id,'edit'),/không bàn giao cho Editor/);
 assert.throws(()=>a.as(LC)('handoffProductionAssets',x.id),/không bàn giao cho Editor/);
 assert.equal(row(a,x.id).stage,'shoot');
});
