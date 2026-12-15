// ===== Sản xuất: chuyển task cũ ("Chọn Editor") sang "VJ tự dựng" =====
// Loaded after production-edit-mode.gs; wraps existing functions only.
// Nothing is converted automatically: old tasks stay "Chọn Editor" until someone presses
// "Chuyển sang VJ tự dựng" on the task, or uses the bulk screen (Leader).
//
// Giai đoạn (phase) of an unfinished "Chọn Editor" task:
//  none       — chưa có Editor (and not handed off)
//  not_handed — có Editor, chưa bàn giao Raw
//  waiting    — đã bàn giao Raw, Editor CHƯA nhận / chưa có cập nhật nào ("Chờ Editor nhận")
//  editing    — Editor đã nhận hoặc đã có cập nhật ("Editor đang dựng")
//
// "Editor đã nhận / đã bắt đầu" (peEditorStarted_) = any Editor action after the handoff that the
// code records on the task: Editor bấm "Nhận Raw" (editor_accepted_at, new), Tiến độ Edit > 0
// (editor_progress), a Final link (final_url) or a Final status (final_delivery_status), or the
// task in Final review/revision (stage review | revision). editor_received_at alone does NOT count:
// the system writes it at handoff time, the Editor does nothing for it.
//
// Concurrency: a conversion re-reads the task and writes it (edit_mode, stage, cleared handoff)
// in the same write as its checks. On the web every request runs against one snapshot and its
// commit is rejected when another request wrote ProductionItems meanwhile (patch-commit), then
// retried on fresh data, so of "Editor nhận Raw" and "VJ tự dựng" exactly one wins and the other
// gets "Task vừa được <người kia> nhận…". On Apps Script the script lock gives the same result.

let PS_SILENT=false; // set while a conversion removes the Editor team: notifications are grouped by us
const PS_PHASES={none:'Chưa có Editor',not_handed:'Chưa bàn giao',waiting:'Chờ Editor nhận',editing:'Editor đang dựng'};
function psName_(id){const p=person_(id);return p?String(p.raw_name||p.name):String(id||'');}
function psHanded_(x){return !!(x.editor_handoff_at||x.editor_received_at)||['edit','review','revision'].includes(String(x.stage));}
function peEditorStarted_(x){
 return !!String(x.editor_accepted_at||'')||Number(x.editor_progress||0)>0||!!String(x.final_url||'').trim()||['draft','completed'].includes(String(x.final_delivery_status||''))||['review','revision'].includes(String(x.stage));
}
/** Who started editing, for the loser's message. */
function psStartedBy_(x){const id=String(x.editor_accepted_by||x.editor_progress_by||'')||teamIds_(x,'Editor')[0]||'';return id?psName_(id):'Editor';}
function psPhase_(x){
 if(peMode_(x)==='self'||String(x.stage)==='deleted'||String(x.stage)==='published'||peDone_(x))return '';
 if(!psHanded_(x))return teamIds_(x,'Editor').length?'not_handed':'none';
 return peEditorStarted_(x)?'editing':'waiting';
}
function psWaitingDays_(x){const t=Date.parse(x.editor_handoff_at||x.editor_received_at||'');return Number.isFinite(t)?Math.max(0,Math.floor((Date.now()-t)/86400000)):0;}

// Read side: every unfinished "Chọn Editor" task carries its phase, so the card shows the right button.
const psWithTeam_=withProductionTeam_;
withProductionTeam_=function(items,team){return psWithTeam_(items,team).map(x=>{const phase=psPhase_(x);return phase?{...x,self_switch_phase:phase}:x;});};
const psWorkProgress_=productionWorkProgress_;
productionWorkProgress_=function(x){return {...psWorkProgress_(x),edit_mode:peMode_(x),editor_accepted_at:String(x.editor_accepted_at||''),editor_accepted_by:String(x.editor_accepted_by||''),self_switch_phase:psPhase_(x)};};

/**
 * Checks one task for a conversion by `u`. Returns {phase} or {skip:'lý do'}.
 * The rules are the same for the button on a task and for the bulk screen.
 */
function psCheck_(u,x,reason){
 if(String(x.stage)==='deleted')return {skip:'Task đã xoá.'};
 if(String(x.stage)==='published'||peDone_(x))return {skip:'Task đã hoàn thành / đã đăng; không chuyển được.'};
 if(peMode_(x)==='self'){
  if(x.self_switched_at&&String(x.self_switched_by)!==String(u.id)&&Date.now()-Date.parse(x.self_switched_at)<600000)return {skip:'Task vừa được '+psName_(x.self_switched_by)+' chuyển sang VJ tự dựng.'};
  return {skip:'Task đã là VJ tự dựng.'};
 }
 const phase=psPhase_(x),lead=productionLead_(u,x),creator=String(x.created_by)===String(u.id),vj=teamIds_(x,'VJ').includes(String(u.id));
 if(phase==='none'||phase==='not_handed'){if(!lead&&!creator)return {skip:'Chỉ Leader phụ trách hoặc người tạo task được chuyển.'};return {phase};}
 if(phase==='waiting'){if(!lead&&!creator&&!vj)return {skip:'Chỉ VJ phụ trách task, người tạo task hoặc Leader phụ trách được chuyển.'};return {phase};}
 // editing: "thu hồi bàn giao"
 if(!lead){
  // A VJ / creator who saw "Chờ Editor nhận" lost the race to the Editor.
  if(vj||creator)return {skip:'Task vừa được '+psStartedBy_(x)+' nhận; Editor đang dựng, chỉ Leader phụ trách được thu hồi.'};
  return {skip:'Editor đang dựng: chỉ Leader phụ trách được chuyển (thu hồi bàn giao).'};
 }
 if(String(reason||'').trim().length<3)return {skip:'Editor đang dựng: cần nhập lý do thu hồi bàn giao.'};
 return {phase};
}

/** Writes one conversion. Caller is inside createWriteScope_. Returns the record for grouped notices, or {skip}. */
function psConvertOne_(u,id,reason,expected){
 const lock=LockService.getScriptLock();lock.waitLock(15000);let rec;
 try{
  let f;try{f=productionRow_(id,true);}catch(e){return {skip:'Không tìm thấy task.'};}
  const x=withProductionTeam_([f.item])[0],check=psCheck_(u,x,reason);if(check.skip)return check;
  // The screen showed "Chờ Editor nhận" but the Editor has just accepted: report it, do not silently take the task.
  if(expected==='waiting'&&check.phase==='editing')return {skip:'Task vừa được '+psStartedBy_(x)+' nhận.'};
  const phase=check.phase,now=new Date().toISOString(),editors=teamIds_(x,'Editor'),handed=phase==='waiting'||phase==='editing';
  productionExtraValue_(f,'edit_mode','self');
  productionExtraValue_(f,'self_switched_at',now);productionExtraValue_(f,'self_switched_by',String(u.id));
  productionExtraValue_(f,'self_switch_phase',phase);productionExtraValue_(f,'self_switch_reason',String(reason||'').trim().slice(0,500));
  productionExtraValue_(f,'self_switch_editor_ids',editors.join(','));
  if(handed){
   // Back to "VJ đang làm"; Raw / Voice / Kịch bản (and any Final draft) stay on the task.
   productionExtraValue_(f,'self_switch_handoff_at',String(x.editor_handoff_at||x.editor_received_at||''));
   for(const k of ['editor_handoff_at','editor_received_at','editor_handoff_signature','editor_accepted_at','editor_accepted_by','editor_progress','editor_progress_at','editor_progress_by'])if(Object.prototype.hasOwnProperty.call(f.item,k)&&String(f.item[k]??'')!=='')productionExtraValue_(f,k,'');
   productionSet_(f,'deadline','');productionSet_(f,'stage','shoot');
  }
  productionSet_(f,'updated_at',now);
  rec={id:String(x.id),title:String(x.title||''),project:String(x.project||''),department:String(x.department||''),phase,editors,vj:teamIds_(x,'VJ'),created_by:String(x.created_by||''),reason:String(reason||'').trim()};
 }finally{lock.releaseLock()}
 // Remove the Editor team the normal way (Editor work items cancelled), without the usual per-task notices.
 if(rec.editors.length){
  const f=productionRow_(id),before={...withProductionTeam_([f.item])[0]};
  PS_SILENT=true;
  try{
   productionSet_(f,'editor_id','');f.item.editor_id='';
   syncProductionNames_(productionRow_(id));SpreadsheetApp.flush();
   const fresh=productionRow_(id).item;syncProductionTasks_(fresh,before,u);
   if(book_().getSheetByName('ProductionTeam'))saveTeamRole_(fresh,'Editor',[],u);
  }finally{PS_SILENT=false;}
 }
 const label={none:'Chọn Editor (chưa có Editor)',not_handed:'Chọn Editor (chưa bàn giao)',waiting:'Chọn Editor (chờ Editor nhận)',editing:'Chọn Editor (Editor đang dựng)'}[rec.phase];
 pcLog_(id,'self_switch',label+(rec.editors.length?' · '+rec.editors.map(psName_).join(', '):''),'VJ tự dựng',u,rec.phase==='editing'?'Thu hồi bàn giao: '+rec.reason:rec.reason);
 return rec;
}
const psNotifyAssign_=notifyProductionAssignments_;
notifyProductionAssignments_=function(x,before,u){if(PS_SILENT)return;return psNotifyAssign_(x,before,u);};
const psProjectNotify_=projectNotify_;
projectNotify_=function(id,event,decision,note){if(PS_SILENT)return false;return psProjectNotify_(id,event,decision,note);};
// The "bàn giao tư liệu 12 giờ" reminder is for handing Raw to an Editor; a converted task has none.
const psRawAlerts_=rawDeliveryAlertPlans_;
rawDeliveryAlertPlans_=function(items,now){return psRawAlerts_(items.filter(x=>!(peMode_(x)==='self'&&x.self_switched_at)),now);};

/** ONE Telegram message per person, listing every task of this conversion that concerns them. */
function psNotify_(u,recs){
 const box=new Map(),add=(who,line,head)=>{who=String(who||'');if(!who||who===String(u.id))return;const b=box.get(who)||{heads:new Set(),lines:[]};b.heads.add(head);b.lines.push(line);box.set(who,b);};
 const one=recs.length===1;
 for(const r of recs){
  const t=r.title+' ('+r.project+')';
  for(const e of r.editors){
   if(r.phase==='editing')add(e,'• '+t+'\n  Lý do: '+r.reason,'⚠️ THU HỒI BÀN GIAO\n'+u.name+' đã chuyển task sang VJ tự dựng. Bạn không cần dựng nữa; link Raw/Voice giữ nguyên cho VJ.');
   else if(r.phase==='waiting')add(e,'• '+t,(r.vj.includes(String(u.id))?u.name+' đã nhận lại ':u.name+' đã chuyển ')+(one?r.title+' để tự dựng, bạn không cần nhận Raw nữa.':'các task dưới đây cho VJ tự dựng, bạn không cần nhận Raw nữa:'));
   else add(e,'• '+t,'ℹ️ Task đã chuyển cho VJ tự dựng'+(one?'':' (bạn không còn là Editor):'));
  }
  for(const v of r.vj)add(v,'• '+t+(r.phase==='waiting'||r.phase==='editing'?'\n  Raw/Voice đã có giữ nguyên':''),'🎬 TASK CHUYỂN SANG VJ TỰ DỰNG\nNgười chuyển: '+u.name+'\nBạn dựng, đăng rồi bấm "Hoàn thành" trên task:');
  if(r.phase==='waiting'){
   const leaders=people_().filter(p=>role_(p.role)==='leader'&&String(p.department)===r.department).map(p=>String(p.telegram_id));
   for(const l of leaders)add(l,'• '+t+' · Editor: '+(r.editors.map(psName_).join(', ')||'—'),'ℹ️ Task chờ Editor nhận đã chuyển cho VJ tự dựng\nNgười chuyển: '+u.name+':');
  }
 }
 const stamp=Date.now();
 for(const [who,b] of box)queueNotification_('self-switch:'+stamp+':'+u.id+':'+who,who,[...b.heads].join('\n')+'\n'+b.lines.join('\n')+'\n👉 Mở Mini App → Sản xuất.');
}

/** Button on one task: "Chuyển sang VJ tự dựng" (Leader / người tạo) or "Tự dựng task này" (VJ, task chờ Editor nhận). */
function convertToSelfEdit(initData,id,data){
 const u=auth_(initData);productionWritable_(u);data=data&&typeof data==='object'?data:{};
 const reason=String(data.reason||'').trim();if(reason.length>500)throw Error('Lý do tối đa 500 ký tự.');
 return createWriteScope_(()=>{
  const rec=psConvertOne_(u,id,reason,String(data.expected_phase||''));
  if(rec.skip)throw Error(rec.skip);
  let warning='';try{psNotify_(u,[rec]);}catch(e){console.error(e);warning='Đã chuyển; cần kiểm tra thông báo.';}
  return productionResult_(id,warning);
 });
}

/** Bulk screen (Leader): convert many tasks; skipped tasks come back with their reason. */
function convertToSelfEditBatch(initData,data){
 const u=auth_(initData);productionWritable_(u);data=data&&typeof data==='object'?data:{};
 if(u.role!=='leader')throw Error('Chỉ Leader được chuyển hàng loạt.');
 const ids=[...new Set((Array.isArray(data.ids)?data.ids:[]).map(String).filter(Boolean))];
 if(!ids.length)throw Error('Hãy chọn ít nhất một task.');if(ids.length>200)throw Error('Mỗi lần chuyển tối đa 200 task.');
 const reason=String(data.reason||'').trim();if(reason.length>500)throw Error('Lý do tối đa 500 ký tự.');
 const expected=data.expected&&typeof data.expected==='object'?data.expected:{};
 return createWriteScope_(()=>{
  const converted=[],skipped=[];
  for(const id of ids){
   let title=id;try{title=String(productionRow_(id,true).item.title||id);}catch(e){}
   try{const rec=psConvertOne_(u,id,reason,String(expected[id]||''));if(rec.skip)skipped.push({id,title,reason:rec.skip});else converted.push(rec);}
   catch(e){skipped.push({id,title,reason:String(e?.message||e)});}
  }
  let warning='';if(converted.length)try{psNotify_(u,converted);}catch(e){console.error(e);warning='Đã chuyển; cần kiểm tra thông báo.';}
  SpreadsheetApp.flush();
  return {ok:true,converted:converted.map(r=>({id:r.id,title:r.title,phase:r.phase})),skipped,warning};
 });
}

/** Bulk screen list: unfinished "Chọn Editor" tasks. Leader: own department; Ban giám đốc: all (view only). */
function selfSwitchCandidates(initData,filters){
 const u=auth_(initData);if(!['leader','director'].includes(u.role))throw Error('Chỉ Leader hoặc Ban giám đốc mở được màn hình này.');
 const f=filters&&typeof filters==='object'?filters:{},project=String(f.project||'').trim(),phase=String(f.phase||''),vj=String(f.vj||'');
 if(phase&&!PS_PHASES[phase])throw Error('Giai đoạn không hợp lệ.');
 return readScope_(()=>{
  const team=teamRows_(),all=withProductionTeam_(webActiveProductionRows_(productionVisibleRows_(u,team)).filter(x=>String(x.stage)!=='deleted'),team).filter(x=>x.self_switch_phase&&(isDirector_(u)||productionLead_(u,x)));
  const names=ids=>ids.map(psName_).join(', ');
  const rows=all.map(x=>({id:String(x.id),title:String(x.title||''),project:String(x.project||''),vj_ids:x.vj_ids,vj:names(x.vj_ids),editor_ids:x.editor_ids,editor:names(x.editor_ids),phase:x.self_switch_phase,phase_label:PS_PHASES[x.self_switch_phase],waiting_days:x.self_switch_phase==='waiting'?psWaitingDays_(x):null,handoff_at:String(x.editor_handoff_at||x.editor_received_at||'')}));
  const projects=[...new Set(rows.map(r=>r.project).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'vi'));
  const vjs=[...new Map(rows.flatMap(r=>r.vj_ids.map(id=>[String(id),psName_(id)]))).entries()].map(([id,name])=>({id,name})).sort((a,b)=>a.name.localeCompare(b.name,'vi'));
  const order={waiting:0,editing:1,not_handed:2,none:3};
  const items=rows.filter(r=>(!project||r.project===project)&&(!phase||r.phase===phase)&&(!vj||r.vj_ids.map(String).includes(vj)))
   .sort((a,b)=>order[a.phase]-order[b.phase]||(a.phase==='waiting'?(Date.parse(a.handoff_at)||0)-(Date.parse(b.handoff_at)||0):0)||a.title.localeCompare(b.title,'vi'));
  return {ok:true,items,projects,vjs,phases:PS_PHASES,can_convert:u.role==='leader'};
 });
}

/** Editor: "Nhận Raw" — the Editor starts on the handed-off task (from here only the Leader can take it back). */
function acceptEditorRaw(initData,id){
 const u=auth_(initData);productionWritable_(u);
 return createWriteScope_(()=>{
  const lock=LockService.getScriptLock();lock.waitLock(15000);
  try{
   const f=productionRow_(id),x=withProductionTeam_([f.item])[0];
   if(peMode_(x)==='self'){
    if(x.self_switched_at&&String(x.self_switch_editor_ids||'').split(',').includes(String(u.id)))throw Error('Task vừa được '+psName_(x.self_switched_by)+' nhận lại để tự dựng; bạn không cần nhận Raw nữa.');
    throw Error('Task VJ tự dựng không có Editor.');
   }
   if(!teamIds_(x,'Editor').includes(String(u.id)))throw Error('Chỉ Editor được phân công mới nhận Raw.');
   if(!psHanded_(x))throw Error('Task chưa bàn giao Raw.');
   if(peDone_(x)||String(x.stage)==='published')throw Error('Task đã hoàn thành.');
   if(x.editor_accepted_at)return productionResult_(id);
   const now=new Date().toISOString();
   productionExtraValue_(f,'editor_accepted_at',now);productionExtraValue_(f,'editor_accepted_by',String(u.id));productionSet_(f,'updated_at',now);
  }finally{lock.releaseLock()}
  pcLog_(id,'editor_accept','Chờ Editor nhận','Editor đã nhận Raw',u,'');
  return productionResult_(id);
 });
}
// After the VJ took the task back, the Editor's own actions say so instead of a generic refusal.
function psLostRace_(initData,id){
 try{const u=auth_(initData),x=productionRow_(id).item;
  if(peMode_(x)==='self'&&x.self_switched_at&&String(x.self_switch_editor_ids||'').split(',').includes(String(u.id)))throw Error('Task vừa được '+psName_(x.self_switched_by)+' chuyển sang VJ tự dựng; bạn không cần dựng nữa.');
 }catch(e){if(/Task vừa được/.test(String(e.message)))throw e;}
}
const psSetProgress_=setEditorProgress;
setEditorProgress=function(initData,id,percent){psLostRace_(initData,id);return psSetProgress_(initData,id,percent);};
const psSaveAsset_=saveProductionAsset;
saveProductionAsset=function(initData,id,field,value){if(field==='final_url')psLostRace_(initData,id);return psSaveAsset_(initData,id,field,value);};
const psCompleteFinal_=completeProductionFinal;
completeProductionFinal=function(initData,id){psLostRace_(initData,id);return psCompleteFinal_(initData,id);};
