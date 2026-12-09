import {test} from 'node:test';import assert from 'node:assert/strict';
import {initializeData,createRuntime} from '../runtime.mjs';
import {asWaitingIdea} from './legacy-idea.mjs';

const LC='6001',LR='6002',VJ='6003',ED='6004',CAM='6005',EMP='6006',LM='6007';
function fixture(){
 const d=initializeData(),h=d.books.main.Employees[0];
 for(const [id,name,dept,job,role] of [[LC,'Lan Leader','Content','Leader Content','leader'],[LR,'Rin Leader','Content','Leader Content','leader'],[VJ,'Vy VJ','Content','VJ','employee'],
  [ED,'Em Editor','Media','Editor','employee'],[CAM,'Cường Cam','Media','Cam-op quay phim','employee'],[EMP,'Nhân viên','Kinh doanh','Sales','employee'],[LM,'Minh Leader','Media','Leader Media','leader']])
  d.books.main.Employees.push(h.map(k=>({telegram_id:id,name,department:dept,job_title:job,role,active:'true'}[k]||'')));
 return d;
}
let seq=0;const rid=()=>'pi-request-'+String(++seq).padStart(8,'0');
function app(){
 let data=fixture();
 const as=who=>(method,...args)=>{const rt=createRuntime(data,{employeeId:who},{BOT_TOKEN:'t'});const out=rt.run(method,['supabase',...args]);data=rt.data;return out;};
 const internal=(name,...args)=>{const rt=createRuntime(data,null,{BOT_TOKEN:'t'});const out=rt.run(name,args,true);data=rt.data;return out;};
 as(LC)('createV20Project','VN','Viral');
 return {as,internal,get data(){return data;},set data(v){data=v;}};
}
const base=(over={})=>({project:'VN - Viral',title:'Vlog chợ Hàn',brief:'Quay chợ',vj_id:VJ,vj_ids:[VJ],editor_id:ED,editor_ids:[ED],cam_id:CAM,request_id:rid(),...over});
const rows=(a,name)=>{const t=a.data.books.main[name]||[[]],h=t[0];return t.slice(1).map(r=>Object.fromEntries(h.map((k,i)=>[k,r[i]])));};
const row=(a,id)=>rows(a,'ProductionItems').find(r=>String(r.id)===String(id));
const notes=a=>rows(a,'Notifications').map(n=>({to:String(n.telegram_id),text:String(n.message)}));
const url=s=>'https://example.com/'+s;

test('a VJ creates a task without choosing an Idea reviewer; Idea is recorded as approved by the creator at creation',()=>{
 const a=app(),x=a.as(VJ)('createProductionItem',base({approver_id:''})).item,r=row(a,x.id);
 assert.equal(x.idea_approval,'Duyệt');assert.equal(x.stage,'shoot','stage = V19_APPROVALS.idea_approval.next');
 assert.equal(String(r.idea_approval_reviewer),VJ);assert.equal(String(r.idea_approval_reviewed_at),String(r.created_at));
 assert.equal(r.idea_approval_feedback,'Tự động — không yêu cầu duyệt Idea');
 assert.ok(JSON.parse(r.performance_milestones||'{}').idea,'performance milestone recorded as before');
 // Any approver value sent by an old client is ignored: no Leader check, nobody to review.
 const y=a.as(VJ)('createProductionItem',base({approver_id:EMP,title:'Khác'})).item;assert.equal(String(row(a,y.id).approver_id),'');
 // Replaying the same request does not change anything.
 const again=a.as(VJ)('createProductionItem',{...base(),request_id:x.id}).item;assert.equal(again.idea_approval,'Duyệt');
});

test('notifications: crew is told as before; the Leader message is informational; no Idea reviewer anywhere',()=>{
 const a=app(),x=a.as(VJ)('createProductionItem',base()).item,n=notes(a);
 for(const who of [ED,CAM])assert.ok(n.some(m=>m.to===who&&/PHÂN CÔNG SẢN XUẤT/.test(m.text)),'crew notified: '+who);
 const leader=n.filter(m=>m.to===LC);assert.ok(leader.some(m=>/Có task mới/.test(m.text)&&m.text.includes(x.title)));
 assert.ok(!n.some(m=>/Duyệt hoặc yêu cầu sửa Idea|Người duyệt:|cần kiểm tra phân công/.test(m.text)),'no approval request');
 assert.equal(a.as(LC)('reviewQueue').filter(q=>q.kind==='idea').length,0);
 assert.equal(a.as(LC)('snapshotHome').home?.pendingCount??0,0);
});

test('new tasks: "Không cần duyệt" lets Raw follow the script at once; a chosen script reviewer still blocks Raw',()=>{
 const a=app();
 const free=a.as(VJ)('createProductionItem',base({script_review:'none'})).item;
 a.as(VJ)('saveProductionAsset',free.id,'script_url',url('s'));a.as(VJ)('saveProductionAsset',free.id,'raw_url',url('raw'));
 assert.equal(String(row(a,free.id).raw_url),url('raw'));
 const gated=a.as(VJ)('createProductionItem',base({title:'Có duyệt',script_review:'reviewer',script_reviewer_id:LR})).item;
 a.as(VJ)('saveProductionAsset',gated.id,'script_url',url('s2'));
 assert.throws(()=>a.as(VJ)('saveProductionAsset',gated.id,'raw_url',url('raw2')),/Rin Leader duyệt/);
 a.as(LR)('decideScriptReview',gated.id,'approve','',url('s2'));a.as(VJ)('saveProductionAsset',gated.id,'raw_url',url('raw2'));
});

test('Booking still gets "Booking - " and is approved at creation',()=>{
 const a=app(),x=a.as(LC)('createProductionItem',base({content_type:'booking',title:'Review quán X'})).item;
 assert.equal(x.title,'Booking - Review quán X');assert.equal(x.idea_approval,'Duyệt');assert.equal(x.stage,'shoot');
});

test('old tasks at the Idea step (waiting or "Không duyệt") are moved once by the scheduler; deleted ones stay; rerun changes nothing',()=>{
 const a=app();
 const waiting=a.as(LC)('createProductionItem',base({title:'Chờ duyệt'})).item,rejected=a.as(LC)('createProductionItem',base({title:'Không duyệt'})).item;
 const trashed=a.as(LC)('createProductionItem',base({title:'Thùng rác'})).item,done=a.as(LC)('createProductionItem',base({title:'Đã duyệt'})).item;
 for(const [id,decision] of [[waiting.id,''],[rejected.id,'Không duyệt'],[trashed.id,'']])asWaitingIdea(a.data,id,{approver:LC,decision});
 a.as(LC)('deleteProductionIdea',trashed.id,'Bỏ',true);
 assert.equal(a.as(LC)('reviewQueue').filter(q=>q.kind==='idea').length,1,'before: one old Idea waits for the Leader');
 const before=JSON.stringify(row(a,done.id));
 a.internal('v16Scheduler');
 for(const id of [waiting.id,rejected.id]){const r=row(a,id);assert.equal(r.idea_approval,'Duyệt');assert.equal(r.stage,'shoot');assert.equal(r.idea_approval_feedback,'Tự động duyệt do bỏ bước duyệt Idea');assert.equal(String(r.idea_approval_reviewer),'system');}
 assert.equal(row(a,trashed.id).stage,'deleted','deleted tasks are not reopened');
 assert.equal(JSON.stringify(row(a,done.id)),before,'already approved tasks untouched');
 const log=rows(a,'ProductionChangeLog').filter(l=>l.field==='idea_approval');assert.equal(log.length,2);
 assert.match(String(log.find(l=>String(l.production_id)===String(rejected.id)).before),/Không duyệt/,'the old decision is kept for reference');
 const snapshot=JSON.stringify(a.data.books.main.ProductionItems);
 assert.equal(a.internal('migrateIdeaApprovals_'),0);a.internal('v16Scheduler');
 assert.equal(JSON.stringify(a.data.books.main.ProductionItems),snapshot,'idempotent');assert.equal(rows(a,'ProductionChangeLog').filter(l=>l.field==='idea_approval').length,2);
 assert.equal(a.as(LC)('reviewQueue').filter(q=>q.kind==='idea').length,0,'after: no Idea in any queue');
 assert.equal(a.as(LC)('productionPage',{status:'review'}).total,0,'filter "Idea chờ duyệt" is empty');
});

test('assignment no longer asks for an Idea reviewer and keeps the stored one; no "Người duyệt" role is announced',()=>{
 const a=app(),x=a.as(LC)('createProductionItem',base()).item;
 const r=a.as(LC)('assignProduction',x.id,{vj_id:VJ,vj_ids:[VJ],editor_ids:[ED],cam_id:'',approver_id:''});
 assert.equal(r.ok,true);assert.equal(String(row(a,x.id).approver_id),'','stored value put back');assert.equal(String(row(a,x.id).cam_id),'');
 const old=a.as(LC)('createProductionItem',base({title:'Cũ'})).item;asWaitingIdea(a.data,old.id,{approver:LR});a.internal('v16Scheduler');
 a.as(LC)('assignProduction',old.id,{vj_id:VJ,vj_ids:[VJ],editor_ids:[ED],cam_id:CAM,approver_id:''});
 assert.equal(String(row(a,old.id).approver_id),LR,'an old reviewer is kept as data');
 assert.ok(!notes(a).some(m=>/Vai trò của bạn: Người duyệt|• Người duyệt:/.test(m.text)));
});

test('name/brief can still be edited after creation, without re-approval; history kept',()=>{
 const a=app(),x=a.as(VJ)('createProductionItem',base()).item;
 const r=a.as(VJ)('updateProductionIdea',x.id,'Vlog chợ Hàn (bản 2)','Quay lại',rid()).item;
 assert.equal(r.title,'Vlog chợ Hàn (bản 2)');assert.equal(r.idea_approval,'Duyệt');assert.equal(r.stage,'shoot');
 assert.ok(rows(a,'ProductionIdeaHistory').some(h=>String(h.production_id)===String(x.id)&&h.new_title==='Vlog chợ Hàn (bản 2)'));
 assert.throws(()=>a.as(EMP)('updateProductionIdea',x.id,'X','Y',rid()),/người tạo hoặc Leader/);
 const b=a.as(LC)('createProductionItem',base({content_type:'booking',title:'Quán Y'})).item;
 assert.equal(a.as(LC)('updateProductionIdea',b.id,'Quán Z','b',rid()).item.title,'Booking - Quán Z');
});

test('the creator may delete their task until Raw exists; others may not',()=>{
 const a=app(),x=a.as(VJ)('createProductionItem',base()).item,y=a.as(VJ)('createProductionItem',base({title:'Có Raw'})).item;
 assert.throws(()=>a.as(EMP)('deleteProductionIdea',x.id,'',true));
 assert.equal(a.as(VJ)('deleteProductionIdea',x.id,'Tạo nhầm',true).deletedId,String(x.id));
 a.as(VJ)('saveProductionAsset',y.id,'raw_url',url('raw'));
 assert.throws(()=>a.as(VJ)('deleteProductionIdea',y.id,'Xóa',true),/Leader/);
 assert.equal(a.as(LC)('deleteProductionIdea',y.id,'Leader xóa',true).deletedId,String(y.id));
});
