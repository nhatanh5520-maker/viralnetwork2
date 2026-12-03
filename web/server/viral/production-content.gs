// ===== Sản xuất: "Dạng Nội Dung" (Nuôi kênh / Booking) and the script review chosen at creation =====
// Loaded after booking.gs: it only wraps existing functions and never changes the Booking module.
//
// Columns added on demand to ProductionItems (productionExtraValue_):
//   content_type        'channel' | 'booking'. Old rows: read as 'booking' when the title starts with
//                       "Booking", otherwise 'channel'. Nothing is rewritten in bulk.
//   script_review       'none' | 'reviewer'. Empty on rows created before this change (old behaviour kept).
//   script_reviewer_id  Telegram ID of the Leader who reviews the script when script_review = 'reviewer'.
// The existing script_approval column holds '' (waiting) / 'Duyệt' / 'Không duyệt' (= Cần sửa), with
// script_approval_feedback / _reviewer / _reviewed_at, as the old V19/V20 columns already did.
// Money for bookings is intentionally NOT here; it can later hang off content_type.

const PC_TYPES={channel:'Nuôi kênh',booking:'Booking'};
const PC_PREFIX='Booking - ';
function pcFold_(s){return String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D').toLowerCase();}
/** True when the title already starts with the word "Booking" (accents and case ignored). */
function pcStartsBooking_(title){return /^\s*booking(?![a-z0-9])/.test(pcFold_(title));}
/** Removes a leading "Booking" plus the separator after it ("-", "–", ":", "·", "|"). */
function pcStripBooking_(title){
 const s=String(title||'').trim();if(!pcStartsBooking_(s))return s;
 let rest=s.replace(/^\s*booking(?![a-z0-9])\s*(?:[-–—:·|]+\s*)?/i,'');
 if(rest===s)rest=s.replace(/^\s*\S+?(?=[\s\-–—:·|]|$)\s*(?:[-–—:·|]+\s*)?/,''); // accented spellings
 rest=rest.trim();return rest||s;
}
/** Title stored for a content type: Booking gets exactly one "Booking - " prefix; Nuôi kênh is kept as typed. */
function pcTitle_(title,type){const s=String(title||'').trim();return type==='booking'&&!pcStartsBooking_(s)?PC_PREFIX+s:s;}
/** Content type of a row; old rows are inferred from the title only when read. */
function pcType_(x){const t=String(x?.content_type||'');return PC_TYPES[t]?t:pcStartsBooking_(x?.title)?'booking':'channel';}
function pcTypeInput_(value){if(value===undefined||value===null||value==='')return null;const t=String(value);if(!PC_TYPES[t])throw Error('Dạng Nội Dung chỉ được chọn Nuôi kênh hoặc Booking.');return t;}
function pcReviewMode_(x){const m=String(x?.script_review||'');return m==='none'||m==='reviewer'?m:'';}
function pcCheckReviewer_(id){
 const p=person_(id);
 if(!p||String(p.active).toLowerCase()==='false')throw Error('Người duyệt kịch bản cần là nhân viên đang hoạt động.');
 if(role_(p.role)!=='leader')throw Error('Người duyệt kịch bản phải là Leader đang hoạt động.');
 return String(p.telegram_id);
}
function pcReviewInput_(data){
 if(data.script_review===undefined||data.script_review===null||data.script_review==='')return null;
 const mode=String(data.script_review);if(!['none','reviewer'].includes(mode))throw Error('Duyệt kịch bản chỉ được chọn "Không cần duyệt" hoặc "Chọn người duyệt".');
 if(mode==='none')return {mode,reviewer:''};
 if(!data.script_reviewer_id)throw Error('Hãy chọn người duyệt kịch bản.');
 return {mode,reviewer:pcCheckReviewer_(data.script_reviewer_id)};
}
function pcName_(id){return id?String(person_(id)?.name||id):'';}
function pcLog_(id,field,before,after,u,note){
 let s=book_().getSheetByName('ProductionChangeLog');
 if(!s){s=book_().insertSheet('ProductionChangeLog');s.appendRow(['id','production_id','field','before','after','actor_id','at','note']);}
 s.appendRow([Utilities.getUuid(),String(id),field,String(before??''),String(after??''),String(u.id),new Date().toISOString(),String(note||'').slice(0,500)]);
}
function pcScriptHead_(x){return 'Dự án: '+x.project+'\nNội dung: '+x.title+'\nKịch bản: '+(x.script_url||'(chưa có)');}
function pcNotifyReviewer_(x,u,updated){
 const reviewer=String(x.script_reviewer_id||'');if(!reviewer)return;
 const msg=(updated?'✏️ KỊCH BẢN ĐÃ CẬP NHẬT (đã duyệt trước đó)\n':'📝 KỊCH BẢN CHỜ DUYỆT\n')+pcScriptHead_(x)+'\nNgười gửi: '+pcName_(u.id)+(updated?'':'\n👉 Mở Mini App → Công việc để Duyệt hoặc Yêu cầu sửa.');
 queueNotification_('script-review:'+x.id+':'+(updated?'updated':'submitted')+':'+Date.now()+':'+reviewer,reviewer,msg);
}

// ---- Read side: every item carries its (inferred) content type and a readable script review state. ----
const pcWithTeam_=withProductionTeam_;
withProductionTeam_=function(items,team){
 const out=pcWithTeam_(items,team);let names=null;
 return out.map(x=>{
  const mode=pcReviewMode_(x),reviewer=String(x.script_reviewer_id||'');
  if(mode==='reviewer'&&reviewer&&!names)names=new Map(people_().map(p=>[String(p.telegram_id),String(p.name)]));
  return {...x,content_type:pcType_(x),content_type_label:PC_TYPES[pcType_(x)],script_review:mode,script_reviewer_id:reviewer,script_reviewer_name:mode==='reviewer'?(names?.get(reviewer)||reviewer):''};
 });
};

// ---- Create: content type, prefixed title and script review mode. ----
const pcCreate_=createProductionItemData_;
createProductionItemData_=function(initData,data){
 if(!data||typeof data!=='object')return pcCreate_(initData,data);
 // Callers that do not send the field (the Booking module, older clients) keep the old behaviour:
 // the type is inferred from the title and there is no script review mode.
 const type=pcTypeInput_(data.content_type)||pcType_({title:data.title}),review=pcReviewInput_(data);
 const title=pcTitle_(data.title,type);
 if(title.length>160)throw Error('Tên nội dung tối đa 160 ký tự (kể cả tiền tố "Booking - ").');
 const result=pcCreate_(initData,{...data,title});
 const id=String(result?.item?.id||'');if(!id)return result;
 const f=productionRow_(id);
 if(String(f.item.content_type||'')!==type)productionExtraValue_(f,'content_type',type);
 if(review&&pcReviewMode_(f.item)!==review.mode){productionExtraValue_(f,'script_review',review.mode);productionExtraValue_(f,'script_reviewer_id',review.reviewer);}
 return productionResult_(id,result.warning);
};

// ---- Edit the idea title: keep the prefix that matches the stored type. ----
const pcUpdateIdea_=updateProductionIdea;
updateProductionIdea=function(initData,id,title,brief,requestId){
 const x=productionRow_(id).item,type=pcType_(x);
 const next=type==='booking'?pcTitle_(pcStripBooking_(title)||title,'booking'):String(title||'');
 if(next.length>160)throw Error('Tên nội dung tối đa 160 ký tự (kể cả tiền tố "Booking - ").');
 return pcUpdateIdea_(initData,id,next,brief,requestId);
};

/** Changes "Dạng Nội Dung". Same people who may edit the assignment; adds/removes the "Booking - " prefix. */
function setProductionContentType(initData,id,type){
 const u=auth_(initData);productionWritable_(u);type=pcTypeInput_(type);if(!type)throw Error('Hãy chọn Dạng Nội Dung.');
 return createWriteScope_(()=>{
  const lock=LockService.getScriptLock();lock.waitLock(15000);let before,changed=false;
  try{
   const f=productionRow_(id);before={...f.item};
   if(!canAssignProduction_(u,before))throw Error('Chỉ người tạo task hoặc Leader phụ trách được đổi Dạng Nội Dung.');
   const from=pcType_(before),title=type==='booking'?pcTitle_(before.title,'booking'):pcStripBooking_(before.title);
   if(from===type&&String(before.content_type||'')===type&&title===String(before.title))return productionResult_(id);
   if(title.length>160)throw Error('Tên nội dung tối đa 160 ký tự (kể cả tiền tố "Booking - ").');
   productionExtraValue_(f,'content_type',type);
   if(title!==String(before.title)){f.sheet.getRange(f.row,3).setValue(title);syncProductionNames_(productionRow_(id));}
   productionSet_(f,'updated_at',new Date().toISOString());
   pcLog_(id,'content_type',from,type,u,title!==String(before.title)?'Tên: '+before.title+' → '+title:'');
   changed=true;
  }finally{lock.releaseLock()}
  let warning='';
  if(changed)try{syncProductionTasks_(productionRow_(id).item,before,u)}catch(e){console.error(e);warning='Đã đổi Dạng Nội Dung; cần kiểm tra đồng bộ Công việc.'}
  return productionResult_(id,warning);
 });
}

// ---- Script review gate: Raw / Voice / Editor handoff wait for the chosen reviewer. ----
function pcRequireScript_(id){
 const x=productionRow_(id).item;
 if(pcReviewMode_(x)!=='reviewer'||String(x.script_approval||'')==='Duyệt')return;
 const who=pcName_(x.script_reviewer_id)||'người duyệt';
 throw Error(String(x.script_approval)==='Không duyệt'
  ?'Kịch bản đang cần sửa theo yêu cầu của '+who+'. Sửa và lưu lại kịch bản để gửi duyệt; chưa được lưu Raw, Voice hay bàn giao cho Editor.'
  :'Kịch bản cần được '+who+' duyệt trước khi lưu Raw, Voice hoặc bàn giao cho Editor.');
}
const pcSaveAsset_=saveProductionAsset;
saveProductionAsset=function(initData,id,field,value){
 if(['raw_url','voice_url'].includes(field))pcRequireScript_(id);
 const script=['script_url','detailed_script_url'].includes(field),before=script?normalizeProductionItem_(productionRow_(id).item):null;
 const result=pcSaveAsset_(initData,id,field,value);
 if(script&&pcReviewMode_(before)==='reviewer')pcScriptSaved_(initData,id,before);
 return result;
};
const pcHandoff_=handoffProductionAssets;
handoffProductionAssets=function(initData,id){pcRequireScript_(id);return pcHandoff_(initData,id);};
function pcScriptSaved_(initData,id,before){
 const u=auth_(initData),f=productionRow_(id),x=normalizeProductionItem_(f.item),url=String(x.script_url||'');
 if(!url||url===String(before.script_url||''))return;
 if(String(x.script_approval||'')==='Duyệt'){pcNotifyReviewer_(x,u,true);return;}
 // New or revised script: waiting for the reviewer again.
 if(String(f.item.script_approval||'')!=='')productionExtraValue_(f,'script_approval','');
 pcNotifyReviewer_(x,u,false);
}

/** Reviewer decision: 'approve' or 'revise' (note required). Notifies the VJ team, Cam-op and creator. */
function decideScriptReview(initData,id,decision,note,scriptUrl){
 const u=auth_(initData);productionWritable_(u);
 return createWriteScope_(()=>{
  note=String(note||'').trim();if(note.length>1000)throw Error('Phản hồi tối đa 1000 ký tự.');
  if(!['approve','revise'].includes(decision))throw Error('Quyết định không hợp lệ.');
  if(decision==='revise'&&!note)throw Error('Cần ghi rõ nội dung cần sửa.');
  const lock=LockService.getScriptLock();lock.waitLock(15000);let x;
  try{
   const f=productionRow_(id);x=normalizeProductionItem_(f.item);
   if(pcReviewMode_(x)!=='reviewer')throw Error('Task này không yêu cầu duyệt kịch bản.');
   if(String(x.script_reviewer_id)!==String(u.id))throw Error('Bạn không phải người được chọn duyệt kịch bản của task này.');
   if(!x.script_url)throw Error('VJ chưa lưu kịch bản.');
   if(scriptUrl!==undefined&&String(scriptUrl)!==String(x.script_url))throw Error('Kịch bản vừa được cập nhật. Làm mới rồi xem lại trước khi duyệt.');
   if(String(x.script_approval)==='Duyệt')throw Error('Kịch bản đã được duyệt.');
   if(String(x.script_approval)==='Không duyệt')throw Error('Đang chờ VJ sửa và lưu lại kịch bản.');
   const now=new Date().toISOString(),value=decision==='approve'?'Duyệt':'Không duyệt';
   productionExtraValue_(f,'script_approval',value);productionExtraValue_(f,'script_approval_feedback',note);
   productionExtraValue_(f,'script_approval_reviewer',u.id);productionExtraValue_(f,'script_approval_reviewed_at',now);
   productionSet_(f,'updated_at',now);
  }finally{lock.releaseLock()}
  const team=withProductionTeam_([x])[0],recipients=[...new Set([...team.vj_ids,x.cam_id,x.created_by].map(String).filter(id=>id&&id!==String(u.id)))];
  const msg=(decision==='approve'?'✅ KỊCH BẢN ĐÃ DUYỆT\n':'↩️ KỊCH BẢN CẦN SỬA\n')+pcScriptHead_(x)+'\nNgười duyệt: '+pcName_(u.id)+(note?'\n'+(decision==='approve'?'Ghi chú: ':'Yêu cầu: ')+note:'')+(decision==='approve'?'\n👉 Có thể đi quay, lưu Raw và bàn giao cho Editor.':'\n👉 Sửa kịch bản rồi lưu lại link để gửi duyệt.');
  for(const who of recipients)queueNotification_('script-review:'+id+':'+decision+':'+Date.now()+':'+who,who,msg);
  return productionResult_(id);
 });
}

/** Changes the script review choice after creation; only before Raw exists. Logged in ProductionChangeLog. */
function setProductionScriptReview(initData,id,data){
 const u=auth_(initData);productionWritable_(u);
 if(!data||typeof data!=='object')throw Error('Thiếu thông tin duyệt kịch bản.');
 const review=pcReviewInput_(data);if(!review)throw Error('Hãy chọn "Không cần duyệt" hoặc "Chọn người duyệt".');
 return createWriteScope_(()=>{
  const lock=LockService.getScriptLock();lock.waitLock(15000);let x,notify=false;
  try{
   const f=productionRow_(id);x=normalizeProductionItem_(f.item);
   if(!canAssignProduction_(u,x))throw Error('Chỉ Leader phụ trách hoặc người tạo task được đổi cách duyệt kịch bản.');
   if(String(x.raw_url||'').trim())throw Error('Task đã có Raw nên không đổi được cách duyệt kịch bản.');
   const mode=pcReviewMode_(x),reviewer=String(x.script_reviewer_id||'');
   if(mode===review.mode&&reviewer===review.reviewer)return productionResult_(id);
   productionExtraValue_(f,'script_review',review.mode);productionExtraValue_(f,'script_reviewer_id',review.reviewer);
   // A new reviewer (or a newly required review) starts from "waiting"; nothing approved carries over.
   if(review.mode==='reviewer'){productionExtraValue_(f,'script_approval','');productionExtraValue_(f,'script_approval_feedback','');productionExtraValue_(f,'script_approval_reviewer','');productionExtraValue_(f,'script_approval_reviewed_at','');notify=!!x.script_url;}
   productionSet_(f,'updated_at',new Date().toISOString());
   const label=(m,r)=>m==='reviewer'?'Chọn người duyệt: '+pcName_(r):m==='none'?'Không cần duyệt':'(trước thay đổi)';
   pcLog_(id,'script_review',label(mode,reviewer),label(review.mode,review.reviewer),u,'');
   x=normalizeProductionItem_(productionRow_(id).item);
  }finally{lock.releaseLock()}
  if(notify)try{pcNotifyReviewer_(x,u,false)}catch(e){console.error(e)}
  return productionResult_(id);
 });
}

// ---- Review queue: script reviews waiting for this person (only tasks with a chosen reviewer). ----
function pcScriptWaiting_(x){return pcReviewMode_(x)==='reviewer'&&!!String(x.script_url||'').trim()&&String(x.script_approval||'')===''&&String(x.stage)!=='deleted';}
const pcReviewQueue_=reviewQueue;
reviewQueue=function(initData,scope){
 const list=pcReviewQueue_(initData,scope),u=auth_(initData);
 const people=new Map(people_().map(p=>[String(p.telegram_id),p]));
 const script=rows_('ProductionItems').map(normalizeProductionItem_).filter(x=>x.id&&pcScriptWaiting_(x)&&String(x.script_reviewer_id)===String(u.id)).map(x=>({id:'approval:'+x.id+':script',production_id:String(x.id),kind:'script',title:String(x.title||''),project:String(x.project||''),assignee_name:String(people.get(String(x.created_by))?.name||''),due_at:String(x.shoot_at||''),created_at:String(x.updated_at||x.created_at||'')}));
 return [...script,...list];
};
const pcOpenApproval_=openProductionApprovalTask;
openProductionApprovalTask=function(initData,id,kind){
 if(String(kind)!=='script')return pcOpenApproval_(initData,id,kind);
 const u=auth_(initData),x=productionRow_(id).item;
 if(pcReviewMode_(x)!=='reviewer'||String(x.script_reviewer_id)!==String(u.id))throw Error('Bạn chưa được phân công duyệt kịch bản này');
 return readScope_(()=>({...approvalTargetData_(u,id),kind:'script'}));
};
