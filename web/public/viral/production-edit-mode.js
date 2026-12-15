/* Sản xuất: "Người dựng" — VJ tự dựng (mặc định) / Chọn Editor.
 * Server checks every permission (completeSelfEditedProduction, reopenSelfEditedProduction, setProductionEditMode);
 * this file only shows the controls a person can use. */
(function(){
 const style=document.createElement('style');
 style.textContent='.pe-tag{display:inline-block;vertical-align:middle;margin-left:6px;font-size:10px;font-weight:750;padding:2px 7px;border-radius:20px;background:#123923;color:#55efa0}.pe-block{border-top:1px solid var(--line);margin-top:12px;padding-top:10px}.pe-block .pc-line{font-size:13px;margin:4px 0}.pe-block details{margin-top:8px}.pe-block details summary{cursor:pointer;font-size:13px;font-weight:650;color:var(--green)}.pe-block form{margin-top:8px}.pe-block .hint{font-size:12px;color:var(--muted)}.pe-editors{display:flex;flex-direction:column;gap:6px;max-height:200px;overflow:auto;margin:8px 0}.pe-editors label{display:flex;align-items:center;gap:8px;margin:0;font-weight:500}.pe-editors input{width:auto;margin:0}.pe-done{width:100%}.pe-blocked{font-size:13px;color:var(--amber);margin:6px 0}';
 document.head.append(style);
 const me=()=>String(state?.user?.id||'');
 const name=id=>state?.peopleNames?.[String(id)]||(state?.productionPeople||[]).find(p=>String(p.telegram_id)===String(id))?.name||String(id);
 const modeOf=x=>x?.edit_mode==='self'?'self':'editor';
 const done=x=>['ready','published'].includes(String(x.stage))||x.final_delivery_status==='completed';
 const handedOff=x=>!!(x.editor_handoff_at||x.editor_received_at)||['edit','review','revision'].includes(String(x.stage));
 const canEdit=x=>state?.user?.role!=='director'&&(state?.user?.role==='leader'&&String(x.department)===String(state.user.department)||String(x.created_by)===me()||String(x.content_approver_ids||'').split(',').includes(me()));
 const isLead=x=>state?.user?.role==='leader'&&String(x.department)===String(state.user.department);
 const editorChoices=selected=>(state.productionPeople||[]).filter(p=>productionPickerEligible(p,'editor')||selected.includes(String(p.telegram_id))).map(p=>`<label><input type="checkbox" name="pe_editor" value="${esc(p.telegram_id)}" ${selected.includes(String(p.telegram_id))?'checked':''}><span>${productionPickerLabel(p,'editor')}</span></label>`).join('');
 const modeRadios=(mode,name)=>`<div class="pc-options" role="radiogroup" aria-label="Người dựng"><label><input type="radio" name="${name}" value="self" ${mode==='self'?'checked':''}>VJ tự dựng</label><label><input type="radio" name="${name}" value="editor" ${mode==='editor'?'checked':''}>Chọn Editor</label></div>`;

 function block(x){
  if(String(x.stage)==='deleted')return '';
  const mode=modeOf(x),editors=(x.editor_ids||[x.editor_id]).filter(Boolean).map(String),vj=(x.vj_ids||[x.vj_id]).map(String);
  let html=`<div class="pe-block"><p class="pc-line">Người dựng: <b>${mode==='self'?'VJ tự dựng':esc(editors.map(name).join(', ')||'Chưa chọn Editor')}</b></p>`;
  if(mode==='self'&&x.stage==='published'&&x.self_completed_at)html+=`<p class="pc-line"><small>Hoàn thành bởi ${esc(name(x.self_completed_by))} · ${esc(fmt(x.self_completed_at))}${x.self_completed_note?' · '+esc(x.self_completed_note):''}</small></p>`;
  if(mode==='self'&&!done(x)&&vj.includes(me())&&state.user.role!=='director'){
   const gated=x.script_review==='reviewer'&&x.script_approval!=='Duyệt';
   html+=gated?'<p class="pe-blocked">Cần duyệt kịch bản trước khi hoàn thành.</p><button type="button" class="pe-done" disabled>Hoàn thành</button>'
    :`<details class="pe-complete"><summary>✅ Hoàn thành (đã dựng và đăng)</summary><form data-pe-complete><label>Link video đã đăng (TikTok/Facebook… không bắt buộc)<input name="link" type="url" inputmode="url" placeholder="https://…" maxlength="1000"></label><label>Ghi chú (không bắt buộc)<input name="note" maxlength="1000"></label><button>Xác nhận hoàn thành</button></form></details>`;
  }
  if(mode==='self'&&done(x)&&isLead(x))html+=`<details><summary>↩️ Mở lại task</summary><form data-pe-reopen><label>Lý do mở lại (bắt buộc)<input name="reason" required minlength="3" maxlength="500"></label><button class="danger">Mở lại</button></form></details>`;
  if(canEdit(x)&&!done(x)&&!handedOff(x))html+=`<details><summary>Đổi Người dựng</summary><form data-pe-mode>${modeRadios(mode,'pe_mode_'+esc(x.id))}<div class="pe-editors" ${mode==='editor'?'':'hidden'}>${editorChoices(editors)}</div><button>Lưu Người dựng</button></form></details>`;
  return html+'</div>';
 }
 function decorateCards(){
  const items=approvalFocus?[approvalFocus.item]:state.productionPage?.items||state.productionItems||[];
  $('screen').querySelectorAll('.production-item').forEach((card,i)=>{
   const x=items[i];if(!x||card.querySelector('.pe-block'))return;
   if(modeOf(x)==='self'){
    const h=card.querySelector('.compact-task-heading h2')||card.querySelector('h2');if(h&&!h.querySelector('.pe-tag'))h.insertAdjacentHTML('beforeend','<span class="pe-tag">VJ tự dựng</span>');
    card.querySelectorAll('[data-handoff],[data-advance][data-next="edit"]').forEach(b=>b.remove());
    card.querySelectorAll('.vj-assets p.muted').forEach(p=>{if(/bàn giao cho Editor/.test(p.textContent))p.textContent='VJ tự dựng: lưu kịch bản nếu cần, dựng và đăng video rồi bấm "Hoàn thành" bên dưới.';});
    card.querySelectorAll('.vj-assets summary span').forEach(s=>{if(/Bàn giao tư liệu/.test(s.textContent))s.textContent='🎥 VJ / Cam-op · Tư liệu (không bắt buộc)';});
    card.querySelectorAll('.production-facts div').forEach(d=>{if(/^Editor:/.test(d.textContent))d.textContent='Người dựng: VJ tự dựng';});
   }
   const body=card.querySelector('.task-expanded')||card;body.insertAdjacentHTML('beforeend',block(x));
   const root=body.querySelector('.pe-block');if(!root)return;
   const complete=root.querySelector('[data-pe-complete]');if(complete)complete.onsubmit=e=>{e.preventDefault();const link=complete.elements.namedItem('link').value.trim(),note=complete.elements.namedItem('note').value.trim();if(link&&!/^https:\/\/\S+$/i.test(link)){msg('Link cần bắt đầu bằng https://',true);return;}if(!confirm('Xác nhận "'+x.title+'" đã dựng xong và đã đăng? Task sẽ chuyển sang Đã đăng.'))return;run('completeSelfEditedProduction',x.id,{link,note});};
   const reopen=root.querySelector('[data-pe-reopen]');if(reopen)reopen.onsubmit=e=>{e.preventDefault();const reason=reopen.elements.namedItem('reason').value.trim();if(reason.length<3){msg('Cần ghi lý do mở lại.',true);return;}if(!confirm('Mở lại task "'+x.title+'"? Task quay về trạng thái đang làm.'))return;run('reopenSelfEditedProduction',x.id,reason);};
   const form=root.querySelector('[data-pe-mode]');if(form){const name='pe_mode_'+x.id,list=form.querySelector('.pe-editors');form.querySelectorAll(`[name="${name}"]`).forEach(r=>r.onchange=()=>{list.hidden=form.querySelector(`[name="${name}"]:checked`)?.value!=='editor';});
    form.onsubmit=e=>{e.preventDefault();const mode=form.querySelector(`[name="${name}"]:checked`)?.value,editors=[...form.querySelectorAll('[name="pe_editor"]:checked')].map(c=>c.value);if(mode==='editor'&&!editors.length){msg('Hãy chọn Editor.',true);return;}run('setProductionEditMode',x.id,{edit_mode:mode,editor_ids:mode==='editor'?editors:[]});};}
  });
 }
 // Create form: "Người dựng", default VJ tự dựng (Editor picker hidden).
 function decorateForm(){
  const form=$('productionForm');if(!form||form.querySelector('.pe-fieldset'))return;
  const editorBox=form.querySelector('[data-person-role="editor"]')?.closest('.team-picker')||form.querySelector('[name="editor_team"]')?.closest('.team-picker');
  const anchor=editorBox||form.elements.namedItem('cam_id')?.closest('label');if(!anchor)return;
  anchor.insertAdjacentHTML('beforebegin',`<fieldset class="pc-fieldset pe-fieldset"><legend>Người dựng</legend>${modeRadios('self','edit_mode')}<small>VJ tự dựng: không bàn giao cho Editor; VJ bấm "Hoàn thành" khi đã dựng và đăng.</small></fieldset>`);
  const sync=()=>{const editor=form.querySelector('[name="edit_mode"]:checked')?.value==='editor';if(editorBox)editorBox.hidden=!editor;};
  form.querySelectorAll('[name="edit_mode"]').forEach(r=>r.addEventListener('change',sync));sync();
 }
 function decorateFilter(){
  const screen=$('screen');if(screen.querySelector('.pe-filter')||approvalFocus)return;
  const current=window._productionEditMode||'',label=({self:'VJ tự dựng',editor:'Có Editor'})[current];
  const html=`<div class="pc-type-filter pe-filter"><small>Người dựng</small><div class="chips" role="group" aria-label="Người dựng">${[['','Tất cả'],['self','VJ tự dựng'],['editor','Có Editor']].map(([k,l])=>`<button type="button" class="chip ${current===k?'on':''}" data-pe-filter="${k}" aria-pressed="${current===k}">${l}</button>`).join('')}</div></div>`;
  const after=screen.querySelector('.pc-type-filter');
  if(after)after.insertAdjacentHTML('afterend',html);else{const body=screen.querySelector('.production-filter-body');if(body)body.insertAdjacentHTML('afterbegin',html);else return;}
  if(label){const small=screen.querySelector('.production-filter-panel summary small');if(small)small.textContent=(small.textContent.startsWith('Đang lọc')?small.textContent:'Đang lọc')+' · '+label;}
  screen.querySelectorAll('[data-pe-filter]').forEach(b=>b.onclick=()=>{window._productionEditMode=b.dataset.peFilter;loadProductionPage(0,false,true);});
 }
 if(typeof productionView==='function'){
  const previous=productionView;
  productionView=function(){const out=previous.apply(this,arguments);try{if(tab==='production'&&state){decorateForm();decorateFilter();decorateCards();}}catch(e){console.error(e);}return out;};
 }
 if(typeof run==='function'){
  const previousRun=run;
  run=function(method,...args){
   if(method==='createProductionItem'&&args[0]&&typeof args[0]==='object'){
    const form=$('productionForm');
    if(form){
     const mode=form.querySelector('[name="edit_mode"]:checked')?.value||'self';
     if(mode==='editor'&&!(args[0].editor_ids||[]).length){msg('Hãy chọn Editor, hoặc chọn "VJ tự dựng".',true);return;}
     args[0]={...args[0],edit_mode:mode,...(mode==='self'?{editor_id:'',editor_ids:[]}:{})};
    }
   }
   return previousRun.call(this,method,...args);
  };
 }
})();
