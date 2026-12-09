import {test} from 'node:test';import assert from 'node:assert/strict';
import {initializeData,createRuntime} from '../runtime.mjs';

const LC='5001',LR='5002',VJ='5003',ED='5004',CAM='5005',EMP='5006',DIR='5007';
function fixture(){
 const d=initializeData(),h=d.books.main.Employees[0];
 for(const [id,name,dept,job,role] of [[LC,'Lan Leader','Content','Leader Content','leader'],[LR,'Rin Leader','Content','Leader Content','leader'],[VJ,'Vy VJ','Content','VJ','employee'],
  [ED,'Em Editor','Media','Editor','employee'],[CAM,'Cường Cam','Media','Cam-op quay phim','employee'],[EMP,'Nhân viên','Kinh doanh','Sales','employee'],[DIR,'Giám đốc','BGĐ','Giám đốc','director']])
  d.books.main.Employees.push(h.map(k=>({telegram_id:id,name,department:dept,job_title:job,role,active:'true'}[k]||'')));
 return d;
}
let seq=0;const rid=()=>'pc-request-'+String(++seq).padStart(8,'0');
function app(){
 let data=fixture();
 const as=who=>(method,...args)=>{const rt=createRuntime(data,{employeeId:who},{BOT_TOKEN:'t'});const out=rt.run(method,['supabase',...args]);data=rt.data;return out;};
 as(LC)('createV20Project','VN','Viral');
 return {as,get data(){return data;},set data(v){data=v;}};
}
const base=(over={})=>({project:'VN - Viral',title:'Review quán cà phê X',brief:'Thử',vj_id:VJ,vj_ids:[VJ],editor_id:ED,editor_ids:[ED],cam_id:CAM,approver_id:LC,request_id:rid(),...over});
const rows=(a,name)=>{const t=a.data.books.main[name]||[[]],h=t[0];return t.slice(1).map(r=>Object.fromEntries(h.map((k,i)=>[k,r[i]])));};
const row=(a,id)=>rows(a,'ProductionItems').find(r=>String(r.id)===String(id));
const notes=a=>rows(a,'Notifications').map(n=>({to:String(n.telegram_id),text:String(n.message)}));
const create=(a,over)=>a.as(LC)('createProductionItem',base(over)).item;
// Ideas are approved automatically at creation (no Idea step any more).
const approveIdea=()=>{};
const url=s=>'https://example.com/'+s;

// ===== Phần A: Dạng Nội Dung =====
test('default is Nuôi kênh; Booking gets exactly one "Booking - " prefix',()=>{
 const a=app();
 const plain=create(a,{}),explicit=create(a,{content_type:'channel',title:'Vlog chợ'});
 assert.equal(plain.content_type,'channel');assert.equal(explicit.content_type,'channel');assert.equal(row(a,plain.id).content_type,'channel');
 const b=create(a,{content_type:'booking'});
 assert.equal(b.title,'Booking - Review quán cà phê X');assert.equal(b.content_type,'booking');assert.equal(b.content_type_label,'Booking');
 for(const t of ['Booking - Có sẵn','booking review','BÓOKING: Có dấu'])assert.equal(create(a,{content_type:'booking',title:t}).title,t,'no duplicate prefix for '+t);
 assert.throws(()=>create(a,{content_type:'ads'}),/Nuôi kênh hoặc Booking/);
 assert.throws(()=>create(a,{content_type:'booking',title:'x'.repeat(155)}),/160 ký tự/);
});

test('switching type adds/removes the prefix, syncs Công việc, keeps permissions and logs it',()=>{
 const a=app(),x=create(a,{});
 let r=a.as(LC)('setProductionContentType',x.id,'booking');assert.equal(r.item.title,'Booking - Review quán cà phê X');assert.equal(r.item.content_type,'booking');
 assert.ok(rows(a,'Tasks').some(t=>String(t.title).includes('Booking - Review quán cà phê X')),'Công việc shows the new name');
 r=a.as(LC)('setProductionContentType',x.id,'booking');assert.equal(r.item.title,'Booking - Review quán cà phê X','idempotent');
 r=a.as(LC)('setProductionContentType',x.id,'channel');assert.equal(r.item.title,'Review quán cà phê X');assert.equal(r.item.content_type,'channel');
 assert.ok(!rows(a,'Tasks').some(t=>String(t.title).includes('Booking - ')));
 for(const who of [EMP,VJ])assert.throws(()=>a.as(who)('setProductionContentType',x.id,'booking'),/người tạo task hoặc Leader/);
 assert.throws(()=>a.as(DIR)('setProductionContentType',x.id,'booking'),/Ban giám đốc/);
 assert.deepEqual(rows(a,'ProductionChangeLog').map(l=>[l.field,l.before,l.after]),[['content_type','channel','booking'],['content_type','booking','channel']]);
});

test('editing the idea title keeps the Booking prefix; Telegram messages carry the new name',()=>{
 const a=app(),x=create(a,{content_type:'booking'});
 assert.ok(notes(a).some(n=>n.text.includes('Booking - Review quán cà phê X')),'creation notifications use the prefixed name');
 const r=a.as(LC)('updateProductionIdea',x.id,'Review quán Y','Thử lại',rid());assert.equal(r.item.title,'Booking - Review quán Y');
 const again=a.as(LC)('updateProductionIdea',x.id,'Booking - Review quán Z','Thử lại 2',rid());assert.equal(again.item.title,'Booking - Review quán Z');
 assert.ok(rows(a,'Tasks').some(t=>String(t.title).includes('Booking - Review quán Z')),'Công việc carries the edited, prefixed name');
});

test('old rows: type inferred on read only; filter "Dạng nội dung" works',()=>{
 const a=app(),x=create(a,{}),y=create(a,{title:'Booking cũ ABC'}),z=create(a,{content_type:'booking',title:'Đơn mới'});
 // Simulate rows created before this change: no content_type value at all.
 const t=a.data.books.main.ProductionItems,h=t[0],col=h.indexOf('content_type');for(const r of t.slice(1))if([x.id,y.id].includes(String(r[0])))r[col]='';
 const before=JSON.stringify(a.data.books.main.ProductionItems);
 const page=f=>a.as(LC)('productionPage',{contentType:f}).items.map(i=>[i.title,i.content_type]).sort();
 assert.deepEqual(page('booking'),[['Booking - Đơn mới','booking'],['Booking cũ ABC','booking']]);
 assert.deepEqual(page('channel'),[['Review quán cà phê X','channel']]);
 assert.equal(page('').length,3);
 assert.equal(JSON.stringify(a.data.books.main.ProductionItems),before,'reading never rewrites old rows');
 assert.throws(()=>a.as(LC)('productionPage',{contentType:'ads'}),/không hợp lệ/);
 assert.equal(a.as(LC)('productionPage',{q:'booking - đơn'}).items.length,1,'search finds the prefixed name');
});

test('the Booking module keeps working: its videos are typed Booking and have no script review mode',()=>{
 const a=app(),s=a.as(VJ)('productionPage',{}).items;assert.equal(s.length,0);
 const x=create(a,{title:'Booking · Cafe Phố',content_type:undefined});
 assert.equal(x.content_type,'booking');assert.equal(x.title,'Booking · Cafe Phố');assert.equal(x.script_review,'');
});

// ===== Phần B: duyệt kịch bản =====
test('"Không cần duyệt": after the script VJ saves Raw and hands off at once',()=>{
 const a=app(),x=create(a,{script_review:'none'});approveIdea(a,x.id);
 assert.equal(row(a,x.id).script_review,'none');
 a.as(VJ)('saveProductionAsset',x.id,'script_url',url('script'));
 a.as(VJ)('saveProductionAsset',x.id,'raw_url',url('raw'));
 assert.equal(String(row(a,x.id).raw_url),url('raw'));
 assert.ok(!notes(a).some(n=>/KỊCH BẢN CHỜ DUYỆT/.test(n.text)));
 assert.equal(a.as(LR)('reviewQueue').filter(q=>q.kind==='script').length,0,'not waiting for anyone');
});

test('"Chọn người duyệt": Raw/Voice/handoff blocked until approved; reviewer notified; VJ gets the result',()=>{
 const a=app(),x=create(a,{script_review:'reviewer',script_reviewer_id:LR});approveIdea(a,x.id);
 assert.equal(row(a,x.id).script_reviewer_id,LR);
 assert.throws(()=>a.as(VJ)('saveProductionAsset',x.id,'raw_url',url('raw')),/cần được Rin Leader duyệt/);
 a.as(VJ)('saveProductionAsset',x.id,'script_url',url('s1'));
 assert.ok(notes(a).some(n=>n.to===LR&&/KỊCH BẢN CHỜ DUYỆT/.test(n.text)&&n.text.includes(url('s1'))),'reviewer notified');
 for(const field of ['raw_url','voice_url'])assert.throws(()=>a.as(VJ)('saveProductionAsset',x.id,field,url(field)),/duyệt trước khi lưu Raw/);
 assert.throws(()=>a.as(VJ)('handoffProductionAssets',x.id),/duyệt trước khi lưu Raw/);
 const queue=a.as(LR)('reviewQueue');assert.deepEqual([...queue.filter(q=>q.kind==='script').map(q=>q.production_id)],[String(x.id)]);
 assert.equal(a.as(LR)('openProductionApprovalTask',x.id,'script').kind,'script');
 assert.throws(()=>a.as(LC)('openProductionApprovalTask',x.id,'script'),/chưa được phân công/);
 assert.throws(()=>a.as(LC)('decideScriptReview',x.id,'approve','',url('s1')),/không phải người được chọn/);
 assert.throws(()=>a.as(LR)('decideScriptReview',x.id,'revise','',url('s1')),/ghi rõ/);
 assert.throws(()=>a.as(LR)('decideScriptReview',x.id,'approve','',url('old')),/vừa được cập nhật/);
 a.as(LR)('decideScriptReview',x.id,'revise','Thêm cảnh mở đầu',url('s1'));
 assert.equal(row(a,x.id).script_approval,'Không duyệt');
 assert.ok(notes(a).some(n=>n.to===VJ&&/KỊCH BẢN CẦN SỬA/.test(n.text)&&n.text.includes('Thêm cảnh mở đầu')));
 assert.throws(()=>a.as(VJ)('saveProductionAsset',x.id,'raw_url',url('raw')),/cần sửa theo yêu cầu của Rin Leader/);
 a.as(VJ)('saveProductionAsset',x.id,'script_url',url('s2'));
 assert.equal(row(a,x.id).script_approval,'','resubmitted script waits again');
 a.as(LR)('decideScriptReview',x.id,'approve','OK',url('s2'));
 assert.ok(notes(a).some(n=>n.to===VJ&&/KỊCH BẢN ĐÃ DUYỆT/.test(n.text)));
 a.as(VJ)('saveProductionAsset',x.id,'raw_url',url('raw'));assert.equal(String(row(a,x.id).raw_url),url('raw'));
 assert.equal(a.as(LR)('reviewQueue').filter(q=>q.kind==='script').length,0);
});

test('reviewer must be an active Leader; the filter "chờ duyệt kịch bản" only counts tasks with a reviewer',()=>{
 const a=app();
 assert.throws(()=>create(a,{script_review:'reviewer'}),/chọn người duyệt/);
 for(const who of [VJ,EMP])assert.throws(()=>create(a,{script_review:'reviewer',script_reviewer_id:who}),/Leader đang hoạt động/);
 assert.throws(()=>create(a,{script_review:'maybe'}),/Không cần duyệt/);
 const old=create(a,{title:'Cũ'}),none=create(a,{title:'Không duyệt',script_review:'none'}),rev=create(a,{title:'Có duyệt',script_review:'reviewer',script_reviewer_id:LR});
 for(const t of [old,none,rev])approveIdea(a,t.id);
 const filtered=a.as(LC)('productionPage',{approvalKey:'script_approval',approvalStatus:'pending'}).items.map(i=>i.title);
 assert.deepEqual([...filtered],['Có duyệt']);
});

test('old tasks keep the old behaviour (no script gate)',()=>{
 const a=app(),x=create(a,{});approveIdea(a,x.id);
 assert.equal(a.as(LC)('productionPage',{}).items[0].script_review,'');
 a.as(VJ)('saveProductionAsset',x.id,'raw_url',url('raw'));assert.equal(String(row(a,x.id).raw_url),url('raw'));
});

test('changing the review choice: only before Raw, only Leader/creator, reviewer told at once, history kept',()=>{
 const a=app(),x=create(a,{script_review:'none'});approveIdea(a,x.id);
 a.as(VJ)('saveProductionAsset',x.id,'script_url',url('s1'));
 for(const who of [VJ,EMP])assert.throws(()=>a.as(who)('setProductionScriptReview',x.id,{script_review:'reviewer',script_reviewer_id:LR}),/Leader phụ trách hoặc người tạo/);
 const r=a.as(LC)('setProductionScriptReview',x.id,{script_review:'reviewer',script_reviewer_id:LR});
 assert.equal(r.item.script_review,'reviewer');assert.equal(r.item.script_reviewer_name,'Rin Leader');
 assert.ok(notes(a).some(n=>n.to===LR&&/KỊCH BẢN CHỜ DUYỆT/.test(n.text)),'script already exists → reviewer notified now');
 assert.throws(()=>a.as(VJ)('saveProductionAsset',x.id,'raw_url',url('raw')),/duyệt trước/);
 a.as(LC)('setProductionScriptReview',x.id,{script_review:'none'});
 a.as(VJ)('saveProductionAsset',x.id,'raw_url',url('raw'));
 assert.throws(()=>a.as(LC)('setProductionScriptReview',x.id,{script_review:'reviewer',script_reviewer_id:LR}),/đã có Raw/);
 assert.deepEqual(rows(a,'ProductionChangeLog').map(l=>[l.field,l.before,l.after]),[['script_review','Không cần duyệt','Chọn người duyệt: Rin Leader'],['script_review','Chọn người duyệt: Rin Leader','Không cần duyệt']]);
});
