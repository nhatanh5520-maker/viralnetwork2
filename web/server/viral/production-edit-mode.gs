// ===== Sản xuất: "Người dựng" — VJ tự dựng / Chọn Editor =====
// Loaded last; wraps existing functions only (business.gs / booking.gs unchanged).
// Column edit_mode on ProductionItems: 'self' (VJ edits and posts the video) | 'editor' (old flow).
// Rows without a value (created before this change, or by the Booking module) read as 'editor'.
//
// "Hoàn thành" of a self-edited task records the same milestones as an Editor's "Gửi hoàn thành"
// (edit credit goes to the VJ team), then calls the existing publishProduction, so published_at,
// published_by, stage 'published' and its notifications are exactly the normal ones.

let PE_SWITCHING=false; // set while setProductionEditMode runs the normal assignment
function peMode_(x){return String(x?.edit_mode||'')==='self'?'self':'editor';}
function peModeInput_(value){if(value===undefined||value===null||value==='')return null;const m=String(value);if(!['self','editor'].includes(m))throw Error('Người dựng chỉ được chọn "VJ tự dựng" hoặc "Chọn Editor".');return m;}
function peEditors_(data){return [...new Set([data?.editor_id,...(Array.isArray(data?.editor_ids)?data.editor_ids:[])].map(v=>String(v||'')).filter(Boolean))];}
function peDone_(x){return ['ready','published'].includes(String(x.stage))||String(x.final_delivery_status||'')==='completed';}
function peHandedOff_(x){return !!(x.editor_handoff_at||x.editor_received_at)||['edit','review','revision'].includes(String(x.stage));}
function peBooking_(id){return typeof bookingForProduction_==='function'?bookingForProduction_(id):null;}
/** Runs fn while the self-edited task `id` counts as having its final video (the VJ posted it). */
function peWithSelfFinal_(id,fn){
 const row=productionRow_;
 productionRow_=function(i,allow){const f=row(i,allow);if(String(i)===String(id)&&peMode_(f.item)==='self'&&!String(f.item.final_url||'').trim())f.item={...f.item,final_url:'(VJ tự dựng)'};return f;};
 try{return fn();}finally{productionRow_=row;}
}

// ---- Read side ----
// A self-edited task that the VJ completed counts as "Final done" everywhere (stage, stats), without a Final link.
const peFinalApproved_=productionFinalApproved_;
productionFinalApproved_=function(x){return peFinalApproved_(x)||peMode_(x)==='self'&&x.idea_approval==='Duyệt'&&String(x.final_delivery_status||'')==='completed';};
const peWithTeam_=withProductionTeam_;
withProductionTeam_=function(items,team){return peWithTeam_(items,team).map(x=>({...x,edit_mode:peMode_(x)}));};

// ---- Create ----
const peCreate_=createProductionItemData_;
createProductionItemData_=function(initData,data){
 const mode=data&&typeof data==='object'?peModeInput_(data.edit_mode):null;
 if(!mode)return peCreate_(initData,data); // older callers (Booking module, old clients): old Editor flow
 const editors=peEditors_(data);
 if(mode==='editor'&&!editors.length)throw Error('Hãy chọn Editor, hoặc chọn "VJ tự dựng".');
 const result=peCreate_(initData,mode==='self'?{...data,editor_id:'',editor_ids:[]}:data);
 const id=String(result?.item?.id||'');if(!id)return result;
 const f=productionRow_(id);if(String(f.item.edit_mode||'')!==mode)productionExtraValue_(f,'edit_mode',mode);
 return productionResult_(id,result.warning);
};

// ---- No Editor handoff for self-edited tasks ----
const peHandoff_=handoffProductionAssets;
handoffProductionAssets=function(initData,id){
 if(peMode_(productionRow_(id).item)==='self')throw Error('Task VJ tự dựng không bàn giao cho Editor. Dựng xong và đăng thì bấm "Hoàn thành".');
 return peHandoff_(initData,id);
};

const peAdvance_=advanceProduction;
advanceProduction=function(initData,id,next){
 if(peMode_(productionRow_(id).item)==='self'&&['edit','review','revision'].includes(String(next)))throw Error('Task VJ tự dựng không bàn giao cho Editor. Dựng xong và đăng thì bấm "Hoàn thành".');
 return peAdvance_(initData,id,next);
};

/** VJ team: the video is edited and posted. Optional posted link and note. */
function completeSelfEditedProduction(initData,id,data){
 const u=auth_(initData);productionWritable_(u);data=data&&typeof data==='object'?data:{};
 const link=productionUrl_(data.link),note=String(data.note||'').trim();if(note.length>1000)throw Error('Ghi chú tối đa 1000 ký tự.');
 return createWriteScope_(()=>{
  const lock=LockService.getScriptLock();lock.waitLock(15000);let x;
  try{
   const f=productionRow_(id);x=normalizeProductionItem_(f.item);
   if(peMode_(x)!=='self')throw Error('Chỉ task "VJ tự dựng" mới có nút Hoàn thành; task có Editor dùng "Gửi hoàn thành".');
   if(!teamIds_(x,'VJ').includes(String(u.id)))throw Error('Chỉ VJ phụ trách task mới được bấm Hoàn thành.');
   if(String(x.stage)==='published')return productionResult_(id);
   if(pcReviewMode_(x)==='reviewer'&&String(x.script_approval||'')!=='Duyệt')throw Error('Cần duyệt kịch bản trước khi hoàn thành.');
   if(peBooking_(id)&&typeof bookingRequireScript_==='function')bookingRequireScript_(id);
   if(!productionAssetsReady_(x))throw Error('Task chưa sẵn sàng để hoàn thành.');
   const now=new Date().toISOString(),vj=teamIds_(x,'VJ');
   // Same milestones as an Editor's "Gửi hoàn thành": edit credit goes to the VJ team, never to an Editor.
   productionExtraValue_(f,'editor_progress',100);productionExtraValue_(f,'editor_progress_at',now);productionExtraValue_(f,'editor_progress_by',String(u.id));
   productionExtraValue_(f,'final_delivery_status','completed');productionExtraValue_(f,'final_completed_at',now);
   productionExtraValue_(f,'self_completed_by',String(u.id));productionExtraValue_(f,'self_completed_at',now);productionExtraValue_(f,'self_completed_note',note);
   productionSet_(f,'stage','ready');productionSet_(f,'updated_at',now);
   performanceMilestone_(f,'shoot',[...vj,x.cam_id]);performanceMilestone_(f,'edit',vj);performanceMilestone_(f,'approved',[x.created_by,x.cam_id,...vj]);
  }finally{lock.releaseLock()}
  const facebook=/(^https:\/\/)([a-z0-9-]+\.)*(facebook\.com|fb\.watch|fb\.com)\//i.test(link);
  const result=peWithSelfFinal_(id,()=>publishProduction(initData,id,facebook?'':link,facebook?link:''));
  pcLog_(id,'self_edit','Đang làm','Hoàn thành'+(link?' · '+link:''),u,note);
  let warning=result.warning||'';
  try{
   const fresh=productionRow_(id).item,leaders=people_().filter(p=>role_(p.role)==='leader'&&String(p.department)===String(fresh.department)).map(p=>String(p.telegram_id));
   const msg='✅ '+u.name+' đã hoàn thành '+fresh.title+'\nDự án: '+fresh.project+'\nNgười dựng: VJ tự dựng'+(link?'\nLink đã đăng: '+link:'')+(note?'\nGhi chú: '+note:'');
   for(const who of new Set([String(fresh.created_by),...leaders].filter(w=>w&&w!==String(u.id))))queueNotification_('self-edit-done:'+id+':'+now_()+':'+who,who,msg);
  }catch(e){console.error(e);warning='Đã hoàn thành; cần kiểm tra thông báo.';}
  return productionResult_(id,warning);
 });
}
function now_(){return Date.now();}

/** Leader in charge: reopen a completed self-edited task (reason required). Not for an accepted Booking. */
function reopenSelfEditedProduction(initData,id,reason){
 const u=auth_(initData);productionWritable_(u);reason=String(reason||'').trim();
 if(reason.length<3||reason.length>500)throw Error('Cần ghi lý do mở lại (3–500 ký tự).');
 return createWriteScope_(()=>{
  const x=productionRow_(id).item;
  if(peMode_(x)!=='self')throw Error('Chỉ mở lại được task "VJ tự dựng".');
  if(!productionLead_(u,x))throw Error('Chỉ Leader phụ trách được mở lại task.');
  if(!peDone_(x))throw Error('Task chưa hoàn thành.');
  const b=peBooking_(id);if(b&&b.item.accepted_at)throw Error('Booking đã nghiệm thu; không mở lại task.');
  const result=String(x.stage)==='published'?peWithSelfFinal_(id,()=>setProductionPublished(initData,id,false)):null;
  const lock=LockService.getScriptLock();lock.waitLock(15000);
  try{
   const f=productionRow_(id),now=new Date().toISOString();
   for(const k of ['final_delivery_status','final_completed_at','editor_progress','editor_progress_at','editor_progress_by','self_completed_by','self_completed_at','self_completed_note'])productionExtraValue_(f,k,'');
   productionSet_(f,'stage',V19_APPROVALS.idea_approval.next);productionSet_(f,'updated_at',now);
  }finally{lock.releaseLock()}
  pcLog_(id,'self_edit','Hoàn thành','Mở lại',u,reason);
  try{const fresh=productionRow_(id).item;for(const who of new Set(teamIds_(fresh,'VJ').filter(w=>w!==String(u.id))))queueNotification_('self-edit-reopen:'+id+':'+now_()+':'+who,who,'↩️ TASK ĐƯỢC MỞ LẠI\nNội dung: '+fresh.title+'\nNgười mở: '+u.name+'\nLý do: '+reason+'\n👉 Mở Mini App → Sản xuất để làm tiếp.');}catch(e){console.error(e);}
  return productionResult_(id,result?.warning||'');
 });
}
// A VJ may not turn a completed self-edited task back on its own (only the Leader reopens it).
const peSetPublished_=setProductionPublished;
setProductionPublished=function(initData,id,published){
 const x=productionRow_(id).item;
 if(peMode_(x)==='self'&&!published&&!productionLead_(auth_(initData),x))throw Error('Chỉ Leader phụ trách được mở lại task VJ tự dựng.');
 return peSetPublished_(initData,id,published);
};

/** Switch "VJ tự dựng" ⇄ "Chọn Editor" (same people as the assignment), before completion and handoff. */
function setProductionEditMode(initData,id,data){
 const u=auth_(initData);productionWritable_(u);data=data&&typeof data==='object'?data:{};
 const mode=peModeInput_(data.edit_mode);if(!mode)throw Error('Hãy chọn "VJ tự dựng" hoặc "Chọn Editor".');
 const editors=peEditors_(data);if(mode==='editor'&&!editors.length)throw Error('Hãy chọn Editor.');
 return createWriteScope_(()=>{
  const stored=String(productionRow_(id).item.edit_mode||''),x=withProductionTeam_([productionRow_(id).item])[0],from=peMode_(x);
  if(!canAssignProduction_(u,x))throw Error('Chỉ người tạo task hoặc Leader phụ trách được đổi Người dựng.');
  if(peDone_(x))throw Error('Task đã hoàn thành; không đổi được Người dựng.');
  if(peHandedOff_(x))throw Error('Task đã bàn giao cho Editor; không đổi được Người dựng.');
  if(from===mode&&(mode==='self'||editors.join(',')===x.editor_ids.join(',')))return productionResult_(id);
  // The normal assignment does the Editor team, Công việc and the usual assignment notifications.
  // Booking videos have no Idea approver, which the original assignment still requires: the main VJ
  // passes that check and the stored value is put back right after.
  const booking=!!peBooking_(id),storedApprover=String(productionRow_(id).item.approver_id||'');
  const base={vj_id:x.vj_id,vj_ids:x.vj_ids,cam_id:x.cam_id||'',designer_id:x.designer_id||'',approver_id:booking?(storedApprover||x.vj_id):'',shoot_at:x.shoot_at||''};
  const f0=productionRow_(id);productionExtraValue_(f0,'edit_mode',mode);
  PE_SWITCHING=true;let result;
  try{result=assignProduction(initData,id,{...base,editor_id:mode==='editor'?editors[0]:'',editor_ids:mode==='editor'?editors:[]});}
  catch(e){productionExtraValue_(productionRow_(id),'edit_mode',stored);throw e;}
  finally{PE_SWITCHING=false;}
  if(booking){const f=productionRow_(id);if(String(f.item.approver_id||'')!==storedApprover){productionSet_(f,'approver_id',storedApprover);syncProductionNames_(productionRow_(id));}}
  const names=ids=>ids.map(i=>person_(i)?.name||i).join(', ');
  pcLog_(id,'edit_mode',from==='self'?'VJ tự dựng':'Editor: '+(names(x.editor_ids)||'—'),mode==='self'?'VJ tự dựng':'Editor: '+names(editors),u,'');
  return productionResult_(id,result?.warning||'');
 });
}
// Assigning an Editor in the normal form switches a self-edited task to "Chọn Editor" (same rules).
const peAssign_=assignProductionData_;
assignProductionData_=function(initData,id,data){
 if(PE_SWITCHING||!data||typeof data!=='object')return peAssign_(initData,id,data);
 const x=productionRow_(id).item,editors=peEditors_(data);
 if(peMode_(x)!=='self'||!editors.length)return peAssign_(initData,id,data);
 if(peDone_(x))throw Error('Task VJ tự dựng đã hoàn thành; không giao Editor được nữa.');
 const result=peAssign_(initData,id,data),f=productionRow_(id);
 productionExtraValue_(f,'edit_mode','editor');
 pcLog_(id,'edit_mode','VJ tự dựng','Editor: '+editors.map(i=>person_(i)?.name||i).join(', '),auth_(initData),'Giao Editor trong form phân công');
 return productionResult_(id,result.warning);
};
