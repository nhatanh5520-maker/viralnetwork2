// ===== Sản xuất: no more "Duyệt Idea" step =====
// Loaded last; wraps existing functions only (business.gs / booking.gs stay unchanged).
// The idea_approval data is NOT removed: every new task is recorded as approved by its creator at
// creation time, and its stage moves to V19_APPROVALS.idea_approval.next, exactly as an approval did.
// Everything built on idea_approval (asset lock, productionAssetsReady_, performance, milestones) keeps working.
// Old tasks still waiting (or "Không duyệt") are moved once, by the scheduler, with a log entry.

const PI_NOTE_NEW='Tự động — không yêu cầu duyệt Idea';
const PI_NOTE_OLD='Tự động duyệt do bỏ bước duyệt Idea';
/** Records the idea as approved and moves the stage forward. f: productionRow_ result. */
function piApproveIdea_(f,actorId,note,at){
 const x=f.item,before={idea_approval:String(x.idea_approval||''),reviewer:String(x.idea_approval_reviewer||''),at:String(x.idea_approval_reviewed_at||''),feedback:String(x.idea_approval_feedback||''),stage:String(x.stage||'')};
 productionExtraValue_(f,'idea_approval','Duyệt');
 productionExtraValue_(f,'idea_approval_reviewer',String(actorId||''));
 productionExtraValue_(f,'idea_approval_reviewed_at',at);
 productionExtraValue_(f,'idea_approval_feedback',note);
 performanceMilestone_(f,'idea',[x.created_by]);
 productionSet_(f,'stage',V19_APPROVALS.idea_approval.next);
 productionSet_(f,'updated_at',at);
 return before;
}
function piWaitingIdea_(x){return String(x.stage)==='brief'&&String(x.idea_approval||'')!=='Duyệt';}

// ---- Create: no Idea reviewer required; the creator approves at creation. ----
// web-policy.gs required a Leader in approver_id (also called by its assignment wrapper).
webRequireIdeaLeader_=function(){};
const piCreate_=createProductionItemData_;
createProductionItemData_=function(initData,data){
 const result=piCreate_(initData,data&&typeof data==='object'?{...data,approver_id:''}:data);
 const id=String(result?.item?.id||'');if(!id)return result;
 const f=productionRow_(id);
 if(!piWaitingIdea_(f.item))return result; // idempotent replay of the same request
 const u=auth_(initData);
 piApproveIdea_(f,u.id,PI_NOTE_NEW,String(f.item.created_at||new Date().toISOString()));
 return productionResult_(id,result.warning);
};

// ---- Assignment: no Idea reviewer to choose. ----
// The original assignment code still insists on an approver, so the stored one is kept when it is
// valid, otherwise the main VJ passes that check and the stored value is put back right after.
const piAssign_=assignProductionData_;
assignProductionData_=function(initData,id,data){
 if(!data||typeof data!=='object'||data.approver_id||bookingForProduction_(id))return piAssign_(initData,id,data);
 const x=productionRow_(id).item,stored=String(x.approver_id||''),p=stored?person_(stored):null;
 const vj=String(data.vj_id||(Array.isArray(data.vj_ids)?data.vj_ids[0]:'')||'');
 const keep=p&&(['leader','director'].includes(role_(p.role))||stored===vj);
 const result=piAssign_(initData,id,{...data,approver_id:keep?stored:vj});
 if(!keep){const f=productionRow_(id);if(String(f.item.approver_id||'')!==stored){productionSet_(f,'approver_id',stored);syncProductionNames_(productionRow_(id));return productionResult_(id,result.warning);}}
 return result;
};

// ---- Messages: the approver role disappears; the Leader message is informational. ----
const piRoles_=productionAssignmentRoles_;
productionAssignmentRoles_=function(x){
 const roles=piRoles_(x);
 for(const [id,list] of [...roles]){const kept=list.filter(r=>r.label!=='Người duyệt');if(kept.length)roles.set(id,kept);else roles.delete(id);}
 return roles;
};
const piTeamText_=productionTeamText_;
productionTeamText_=function(x,...rest){return piTeamText_(x&&typeof x==='object'?{...x,approver_id:''}:x,...rest);};
const piSignature_=projectAssignmentSignature_;
projectAssignmentSignature_=function(x){return piSignature_({...x,approver_id:''});};
const piProductionNotify_=productionNotify_;
productionNotify_=function(x,kind,message,recipients){return piProductionNotify_(x,kind,kind==='new'?'🆕 Có task mới (thông tin, không cần duyệt)':message,recipients);};
const piProjectMessage_=projectMessage_;
projectMessage_=function(x,event,decision,note){
 const text=piProjectMessage_(x,event,decision,note);
 if(event!=='created'&&event!=='assignment')return text;
 return text.replace(/^💡 IDEA MỚI/,'🆕 TASK MỚI').split('\n').filter(line=>!line.startsWith('Người duyệt Idea: ')).join('\n');
};
const piProjectNotify_=projectNotify_;
projectNotify_=function(id,event,decision,note){
 if(event!=='created')return piProjectNotify_(id,event,decision,note);
 // With group approvals on, "created" used to post an Idea approval card with buttons; now it is a plain notice.
 const enabled=tgApprovalsEnabled_;tgApprovalsEnabled_=function(){return false;};
 try{return piProjectNotify_(id,event,decision,note);}finally{tgApprovalsEnabled_=enabled;}
};

// ---- Old tasks: one-time move, safe to repeat. Runs inside the normal scheduler commit. ----
/** Approves every task still at the Idea step (waiting or "Không duyệt"). Deleted tasks are untouched. */
function migrateIdeaApprovals_(){
 const waiting=rows_('ProductionItems').filter(x=>x.id&&piWaitingIdea_(x)).map(x=>String(x.id));
 if(!waiting.length)return 0;
 const at=new Date().toISOString();let moved=0;
 for(const id of waiting){
  const f=productionRow_(id);if(!piWaitingIdea_(f.item))continue;
  const before=piApproveIdea_(f,'system',PI_NOTE_OLD,at);
  pcLog_(id,'idea_approval',JSON.stringify(before),'Duyệt · stage '+V19_APPROVALS.idea_approval.next,{id:'system'},PI_NOTE_OLD);
  moved++;
 }
 if(moved)console.log('idea_approval_migrated',moved);
 return moved;
}
const piScheduler_=v16Scheduler;
v16Scheduler=function(){
 try{migrateIdeaApprovals_();}catch(e){if(e&&e.name==='ReadScopeMiss')throw e;console.error('Chuyển task chờ duyệt Idea: '+e);}
 return piScheduler_.apply(this,arguments);
};

// ---- Edit name / brief after creation (the Idea step no longer exists to edit in). ----
// Creator or the Leader in charge, until the video is published. Approval is not reset and nobody
// is asked to re-approve; each change is kept in ProductionIdeaHistory like an idea edit.
const piUpdateIdea_=updateProductionIdea;
updateProductionIdea=function(initData,id,title,brief,requestId){
 if(String(productionRow_(id).item.stage)==='brief')return piUpdateIdea_(initData,id,title,brief,requestId);
 const u=auth_(initData);productionWritable_(u);
 return createWriteScope_(()=>{
  brief=String(brief||'').trim();requestId=String(requestId||'');
  const lock=LockService.getScriptLock();lock.waitLock(15000);let before,changed=false;
  try{
   const f=productionRow_(id);before=f.item;
   const type=pcType_(before),next=type==='booking'?pcTitle_(pcStripBooking_(title)||title,'booking'):String(title||'').trim();
   if(!next||next.length>160||!brief||brief.length>2000||!/^[A-Za-z0-9_-]{16,100}$/.test(requestId))throw Error('Tên, nội dung hoặc mã yêu cầu không hợp lệ (tên tối đa 160 ký tự, nội dung tối đa 2000 ký tự).');
   if(String(before.created_by)!==String(u.id)&&!productionLead_(u,before))throw Error('Chỉ người tạo hoặc Leader phụ trách được sửa tên và nội dung task.');
   if(String(before.stage)==='published')throw Error('Nội dung đã đăng; không sửa tên và nội dung nữa.');
   if(String(before.title)===next&&String(before.brief)===brief)return productionResult_(id);
   const history=sheet_('ProductionIdeaHistory'),all=history.getDataRange().getValues();
   if(all.slice(1).some(r=>String(r[10])===requestId&&String(r[1])===String(id)))return productionResult_(id);
   const version=all.slice(1).filter(r=>String(r[1])===String(id)).length+1,now=new Date().toISOString();
   history.appendRow([Utilities.getUuid(),String(id),version,String(before.title),String(before.brief),next,brief,u.id,now,'',requestId]);
   f.sheet.getRange(f.row,3,1,2).setValues([[next,brief]]);productionSet_(f,'updated_at',now);syncProductionNames_(productionRow_(id));changed=true;
  }finally{lock.releaseLock()}
  let warning='';
  if(changed)try{syncProductionTasks_(productionRow_(id).item,before,u)}catch(e){console.error(e);warning='Đã lưu; cần kiểm tra đồng bộ Công việc.'}
  return productionResult_(id,warning);
 });
};

// ---- Delete: what the creator could do while the Idea waited, they can do until Raw exists. ----
/** Approved automatically (not by a Leader) and nothing shot yet. */
function piEarlyTask_(x){return [PI_NOTE_NEW,PI_NOTE_OLD].includes(String(x.idea_approval_feedback||''))&&!String(x.raw_url||'').trim()&&!String(x.final_url||'').trim();}
const piLeaderDelete_=leaderProductionDelete_;
leaderProductionDelete_=function(u,x){return piLeaderDelete_(u,x)||String(x.created_by)===String(u.id)&&piEarlyTask_(x);};
