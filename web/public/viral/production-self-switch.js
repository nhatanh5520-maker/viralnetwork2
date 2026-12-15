/* Sản xuất: chuyển task cũ ("Chọn Editor") sang "VJ tự dựng".
 * Server checks every rule (convertToSelfEdit, convertToSelfEditBatch, selfSwitchCandidates, acceptEditorRaw);
 * this file only shows the controls a person can use. */
(function(){
 const style=document.createElement('style');
 style.textContent='.ps-block{border-top:1px dashed var(--line);margin-top:10px;padding-top:8px}.ps-block .pc-line{font-size:13px;margin:4px 0}.ps-block details summary{cursor:pointer;font-size:13px;font-weight:650;color:var(--green)}.ps-block form{margin-top:8px}.ps-block .hint{font-size:12px;color:var(--muted)}.ps-phase{display:inline-block;font-size:11px;font-weight:700;padding:2px 8px;border-radius:20px;background:#2a2410;color:#ffd36b}.ps-phase.editing{background:#10283a;color:#6bc8ff}'
  +'.ps-open{margin:8px 0;width:100%}.ps-modal{position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.6);display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:16px}.ps-panel{background:var(--bg,#0d1110);border:1px solid var(--line);border-radius:14px;max-width:960px;width:100%;padding:14px}.ps-panel h2{margin:0 0 6px;font-size:18px}.ps-head{display:flex;justify-content:space-between;align-items:center;gap:8px}.ps-filters{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}.ps-filters label{flex:1 1 180px;margin:0;font-size:12px}'
  +'.ps-table{width:100%;border-collapse:collapse;font-size:13px}.ps-table th,.ps-table td{border-bottom:1px solid var(--line);padding:6px 4px;text-align:left;vertical-align:top}.ps-table input{width:auto;margin:0}.ps-actions{position:sticky;bottom:0;background:inherit;padding-top:10px;display:flex;flex-direction:column;gap:8px}.ps-result{border:1px solid var(--line);border-radius:10px;padding:8px 10px;font-size:13px;margin:8px 0}.ps-result ul{margin:4px 0 0 18px;padding:0}.ps-muted{color:var(--muted);font-size:12px}';
 document.head.append(style);
 const me=()=>String(state?.user?.id||'');
 const isLead=x=>state?.user?.role==='leader'&&String(x.department)===String(state.user.department);
 const PHASE={none:'Chưa có Editor',not_handed:'Chưa bàn giao',waiting:'Chờ Editor nhận',editing:'Editor đang dựng'};
 const ids=(list,one)=>(Array.isArray(list)&&list.length?list:[one]).filter(Boolean).map(String);
 const days=x=>{const t=Date.parse(x.editor_handoff_at||x.editor_received_at||'');return Number.isFinite(t)?Math.max(0,Math.floor((Date.now()-t)/86400000)):0;};

 function block(x){
  const phase=x.self_switch_phase;if(!phase||state.user.role==='director')return '';
  const lead=isLead(x),creator=String(x.created_by)===me(),vj=ids(x.vj_ids,x.vj_id).includes(me()),editor=ids(x.editor_ids,x.editor_id).includes(me());
  let body='';
  if(phase==='waiting'&&editor)body+=`<button type="button" data-ps-accept="${esc(x.id)}">📥 Nhận Raw · bắt đầu dựng</button><p class="hint">Bấm khi bạn bắt đầu dựng. Sau khi nhận, chỉ Leader mới chuyển được task sang VJ tự dựng.</p>`;
  if((phase==='none'||phase==='not_handed')&&(lead||creator))body+=`<button type="button" data-ps-switch>🔁 Chuyển sang VJ tự dựng</button><p class="hint">Bỏ Editor khỏi task; Editor (nếu có) và VJ nhận thông báo.</p>`;
  if(phase==='waiting'&&(vj||lead||creator))body+=`<button type="button" data-ps-switch>${vj?'🎬 Tự dựng task này':'🔁 Chuyển sang VJ tự dựng'}</button><p class="hint">Editor chưa nhận Raw (đã chờ ${days(x)} ngày). Link Raw/Voice giữ nguyên; task về VJ đang làm, VJ bấm "Hoàn thành" khi đã dựng và đăng.</p>`;
  if(phase==='editing'&&lead)body+=`<details><summary>↩️ Thu hồi bàn giao · Chuyển sang VJ tự dựng</summary><form data-ps-revoke><label>Lý do (bắt buộc, Editor sẽ nhận được)<input name="reason" required minlength="3" maxlength="500"></label><button class="danger">Thu hồi và chuyển</button></form><p class="hint">Editor đang dựng. Link Raw/Voice giữ nguyên để VJ dùng.</p></details>`;
  if(!body&&phase!=='editing')return '';
  return `<div class="ps-block"><p class="pc-line">Giai đoạn: <span class="ps-phase ${phase}">${PHASE[phase]}</span></p>${body}</div>`;
 }
 function decorateCards(){
  const items=approvalFocus?[approvalFocus.item]:state.productionPage?.items||state.productionItems||[];
  $('screen').querySelectorAll('.production-item').forEach((card,i)=>{
   const x=items[i];if(!x||card.querySelector('.ps-block'))return;
   const html=block(x);if(!html)return;
   const host=card.querySelector('.pe-block')||card.querySelector('.task-expanded')||card;host.insertAdjacentHTML('beforeend',html);
   const root=host.querySelector('.ps-block');
   const sw=root.querySelector('[data-ps-switch]');if(sw)sw.onclick=()=>{if(!confirm('Chuyển "'+x.title+'" sang VJ tự dựng? Editor sẽ được bỏ khỏi task.'))return;run('convertToSelfEdit',x.id,{expected_phase:x.self_switch_phase});};
   const revoke=root.querySelector('[data-ps-revoke]');if(revoke)revoke.onsubmit=e=>{e.preventDefault();const reason=revoke.elements.namedItem('reason').value.trim();if(reason.length<3){msg('Cần nhập lý do thu hồi bàn giao.',true);return;}if(!confirm('Thu hồi bàn giao "'+x.title+'" và chuyển sang VJ tự dựng?'))return;run('convertToSelfEdit',x.id,{reason,expected_phase:'editing'});};
  });
 }
 // "Nhận Raw" on the Editor's work item too (Công việc).
 if(typeof editorProgressMarkup==='function'){
  const previous=editorProgressMarkup;
  editorProgressMarkup=function(x){const out=previous.apply(this,arguments);try{if(x?.self_switch_phase==='waiting'&&state.user.role!=='director'&&ids(x.editor_ids,x.editor_id).includes(me()))return `<div class="ps-block"><button type="button" data-ps-accept="${esc(x.id)}">📥 Nhận Raw · bắt đầu dựng</button></div>`+out;}catch(e){console.error(e);}return out;};
 }
 document.addEventListener('click',e=>{const b=e.target.closest?.('[data-ps-accept]');if(!b)return;e.preventDefault();run('acceptEditorRaw',b.dataset.psAccept);});

 // ---- Bulk screen (Leader; Ban giám đốc xem) ----
 const bulk={filters:{project:'',phase:'',vj:''},data:null,selected:new Set(),result:null,busy:false};
 function closeBulk(){document.querySelector('.ps-modal')?.remove();}
 async function loadBulk(){
  bulk.busy=true;drawBulk();
  try{const r=await call('selfSwitchCandidates',bulk.filters);if(!r?.ok)throw Error('Không tải được danh sách');bulk.data=r;const live=new Set(r.items.map(i=>i.id));for(const id of [...bulk.selected])if(!live.has(id))bulk.selected.delete(id);}
  catch(e){msg(e.message||String(e),true);}
  finally{bulk.busy=false;drawBulk();}
 }
 function drawBulk(){
  let modal=document.querySelector('.ps-modal');
  if(!modal){modal=document.createElement('div');modal.className='ps-modal';modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.onclick=e=>{if(e.target===modal)closeBulk();};document.body.append(modal);}
  const d=bulk.data,items=d?.items||[],can=!!d?.can_convert,f=bulk.filters;
  const picked=items.filter(i=>bulk.selected.has(i.id)),needReason=picked.some(i=>i.phase==='editing');
  const opt=(v,l,cur)=>`<option value="${esc(v)}" ${String(cur)===String(v)?'selected':''}>${esc(l)}</option>`;
  const result=bulk.result?`<div class="ps-result"><b>Đã chuyển ${bulk.result.converted.length} task</b>${bulk.result.skipped.length?` · Bỏ qua ${bulk.result.skipped.length} task:<ul>${bulk.result.skipped.map(s=>`<li>${esc(s.title)}: ${esc(s.reason)}</li>`).join('')}</ul>`:''}${bulk.result.warning?`<p class="ps-muted">${esc(bulk.result.warning)}</p>`:''}</div>`:'';
  modal.innerHTML=`<div class="ps-panel"><div class="ps-head"><h2>Chuyển task cũ sang VJ tự dựng</h2><button type="button" data-ps-close aria-label="Đóng">✕</button></div>
   <p class="ps-muted">Task chưa hoàn thành đang ở dạng "Chọn Editor"${state.user.role==='leader'?' của bộ phận bạn':''}. Mỗi người nhận một tin Telegram gom các task liên quan.${can?'':' Ban giám đốc chỉ xem.'}</p>
   <div class="ps-filters"><label>Dự án<select data-ps-f="project">${opt('','Tất cả',f.project)}${(d?.projects||[]).map(p=>opt(p,p,f.project)).join('')}</select></label>
   <label>Giai đoạn<select data-ps-f="phase">${opt('','Tất cả',f.phase)}${Object.entries(PHASE).map(([k,l])=>opt(k,l,f.phase)).join('')}</select></label>
   <label>VJ<select data-ps-f="vj">${opt('','Tất cả',f.vj)}${(d?.vjs||[]).map(v=>opt(v.id,v.name,f.vj)).join('')}</select></label></div>
   ${result}
   ${bulk.busy&&!d?'<p>Đang tải…</p>':items.length?`<table class="ps-table"><thead><tr>${can?`<th><input type="checkbox" data-ps-all aria-label="Chọn tất cả" ${picked.length===items.length?'checked':''}></th>`:''}<th>Task</th><th>Dự án</th><th>VJ</th><th>Editor</th><th>Giai đoạn</th></tr></thead><tbody>${items.map(i=>`<tr>${can?`<td><input type="checkbox" data-ps-pick="${esc(i.id)}" ${bulk.selected.has(i.id)?'checked':''} aria-label="Chọn ${esc(i.title)}"></td>`:''}<td>${esc(i.title)}</td><td>${esc(i.project)}</td><td>${esc(i.vj||'—')}</td><td>${esc(i.editor||'—')}</td><td><span class="ps-phase ${esc(i.phase)}">${esc(i.phase_label)}</span>${i.phase==='waiting'?`<br><small>Đã chờ ${esc(i.waiting_days)} ngày</small>`:''}</td></tr>`).join('')}</tbody></table>`:'<p class="ps-muted">Không có task nào phù hợp.</p>'}
   ${can?`<div class="ps-actions">${needReason?`<label>Lý do chung cho task "Editor đang dựng" (bắt buộc, thu hồi bàn giao)<input data-ps-reason maxlength="500" value="${esc(bulk.reason||'')}"></label>`:''}<button type="button" data-ps-run ${picked.length&&!bulk.busy?'':'disabled'}>${bulk.busy?'Đang xử lý…':`🔁 Chuyển ${picked.length||''} task sang VJ tự dựng`}</button></div>`:''}</div>`;
  modal.querySelector('[data-ps-close]').onclick=closeBulk;
  modal.querySelectorAll('[data-ps-f]').forEach(s=>s.onchange=()=>{bulk.filters[s.dataset.psF]=s.value;bulk.result=null;loadBulk();});
  modal.querySelectorAll('[data-ps-pick]').forEach(c=>c.onchange=()=>{c.checked?bulk.selected.add(c.dataset.psPick):bulk.selected.delete(c.dataset.psPick);drawBulk();});
  const all=modal.querySelector('[data-ps-all]');if(all)all.onchange=()=>{items.forEach(i=>all.checked?bulk.selected.add(i.id):bulk.selected.delete(i.id));drawBulk();};
  const reason=modal.querySelector('[data-ps-reason]');if(reason)reason.oninput=()=>{bulk.reason=reason.value;};
  const go=modal.querySelector('[data-ps-run]');if(go)go.onclick=async()=>{
   const chosen=items.filter(i=>bulk.selected.has(i.id)),why=String(bulk.reason||'').trim();
   if(chosen.some(i=>i.phase==='editing')&&why.length<3){msg('Task "Editor đang dựng" cần nhập lý do chung (thu hồi bàn giao).',true);return;}
   if(!confirm('Chuyển '+chosen.length+' task sang VJ tự dựng? Editor sẽ được bỏ khỏi các task này.'))return;
   bulk.busy=true;drawBulk();
   try{const r=await call('convertToSelfEditBatch',{ids:chosen.map(i=>i.id),reason:why,expected:Object.fromEntries(chosen.map(i=>[i.id,i.phase]))});bulk.result=r;bulk.selected.clear();msg('Đã chuyển '+r.converted.length+' task'+(r.skipped.length?', bỏ qua '+r.skipped.length:'')+'.');}
   catch(e){msg(e.message||String(e),true);}
   finally{bulk.busy=false;}
   await loadBulk();if(typeof loadProductionPage==='function')loadProductionPage(0,false,true);
  };
 }
 function openBulk(){bulk.result=null;bulk.selected.clear();bulk.data=null;loadBulk();}
 function decorateBulkButton(){
  if(!['leader','director'].includes(state?.user?.role)||approvalFocus)return;
  const screen=$('screen');if(screen.querySelector('.ps-open'))return;
  const anchor=screen.querySelector('.production-filter-panel');
  const html='<button type="button" class="ps-open secondary">🔁 Chuyển task cũ sang VJ tự dựng</button>';
  if(anchor)anchor.insertAdjacentHTML('beforebegin',html);else screen.insertAdjacentHTML('afterbegin',html);
  screen.querySelector('.ps-open').onclick=openBulk;
 }
 if(typeof productionView==='function'){
  const previous=productionView;
  productionView=function(){const out=previous.apply(this,arguments);try{if(tab==='production'&&state){decorateBulkButton();decorateCards();}}catch(e){console.error(e);}return out;};
 }
})();
