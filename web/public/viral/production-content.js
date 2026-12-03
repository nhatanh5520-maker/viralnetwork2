/* Sản xuất: "Dạng Nội Dung" (Nuôi kênh / Booking) and "Duyệt kịch bản" on the create form and on task cards.
 * Permissions are checked on the server (setProductionContentType, setProductionScriptReview, decideScriptReview);
 * this file only hides controls a person cannot use. */
(function(){
 const style=document.createElement('style');
 style.textContent='.pc-badge{display:inline-block;vertical-align:middle;margin-left:6px;font-size:10px;font-weight:750;letter-spacing:.02em;padding:2px 7px;border-radius:20px;background:#4a3a17;color:#ffd98a}.pc-fieldset{border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin:0 0 12px}.pc-fieldset legend{font-size:13px;font-weight:700;padding:0 4px}.pc-options{display:flex;gap:8px;flex-wrap:wrap}.pc-options label{display:flex;align-items:center;gap:6px;margin:0;padding:8px 12px;border:1px solid var(--line);border-radius:10px;cursor:pointer;font-weight:600}.pc-options label:has(input:checked){border-color:var(--green);background:#123923}.pc-options input{width:auto;margin:0}.pc-fieldset small{display:block;color:var(--muted);margin-top:6px}.pc-fieldset .pc-reviewer{margin:10px 0 0}.pc-block{border-top:1px solid var(--line);margin-top:12px;padding-top:10px}.pc-line{font-size:13px;margin:4px 0}.pc-line b{font-weight:700}.pc-state{display:inline-block;font-size:11px;font-weight:750;border-radius:20px;padding:2px 8px;background:#2a3038;color:#c7d0dc}.pc-state.ok{background:#123923;color:#55efa0}.pc-state.wait{background:#3d2c18;color:var(--amber)}.pc-state.fix{background:#4a2420;color:#ffc4be}.pc-review textarea{width:100%;margin:8px 0}.pc-review .actions{display:flex;gap:8px;flex-wrap:wrap}.pc-block details{margin-top:8px}.pc-block details summary{cursor:pointer;font-size:13px;font-weight:650;color:var(--green)}.pc-block form{margin-top:8px}.pc-type-filter{margin:0 0 12px}.pc-type-filter>small{display:block;font-weight:700;margin-bottom:6px}';
 document.head.append(style);

 const TYPES=[['channel','Nuôi kênh'],['booking','Booking']];
 const fold=s=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
 const startsBooking=t=>/^\s*booking(?![a-z0-9])/.test(fold(t));
 const typeOf=x=>x?.content_type==='booking'||x?.content_type==='channel'?x.content_type:startsBooking(x?.title)?'booking':'channel';
 const me=()=>String(state?.user?.id||'');
 // Mirrors the server rule for editing the assignment (Leader of the department, creator, content approver).
 const canEdit=x=>state?.user?.role!=='director'&&(state?.user?.role==='leader'&&String(x.department)===String(state.user.department)||String(x.created_by)===me()||String(x.content_approver_ids||'').split(',').includes(me()));
 const reviewers=selected=>(state.productionPeople||[]).filter(p=>productionPickerEligible(p,'approver')).map(p=>`<option value="${esc(p.telegram_id)}" ${String(p.telegram_id)===String(selected||'')?'selected':''}>${productionPickerLabel(p,'approver')}</option>`).join('');
 const reviewFields=(mode,reviewer,name)=>`<div class="pc-options" role="radiogroup" aria-label="Duyệt kịch bản"><label><input type="radio" name="${name}" value="none" ${mode!=='reviewer'?'checked':''}>Không cần duyệt</label><label><input type="radio" name="${name}" value="reviewer" ${mode==='reviewer'?'checked':''}>Chọn người duyệt</label></div><label class="pc-reviewer" ${mode==='reviewer'?'':'hidden'}>Người duyệt kịch bản<select name="script_reviewer_id" ${mode==='reviewer'?'required':''}><option value="">Chọn Leader duyệt</option>${reviewers(reviewer)}</select></label>`;
 const bindReview=(root,name)=>{const box=root.querySelector('.pc-reviewer'),select=box?.querySelector('select');root.querySelectorAll(`[name="${name}"]`).forEach(r=>r.onchange=()=>{const on=root.querySelector(`[name="${name}"]:checked`)?.value==='reviewer';if(box)box.hidden=!on;if(select)select.required=on;});};

 function scriptLine(x){
  const mode=x.script_review;if(mode!=='none'&&mode!=='reviewer')return '';
  if(mode==='none')return '<p class="pc-line">Kịch bản: <span class="pc-state">Không cần duyệt</span></p>';
  const who=esc(x.script_reviewer_name||'người duyệt'),status=String(x.script_approval||'');
  const state=status==='Duyệt'?'<span class="pc-state ok">Đã duyệt</span>':status==='Không duyệt'?'<span class="pc-state fix">Cần sửa</span>':x.script_url?`<span class="pc-state wait">Chờ ${who} duyệt</span>`:`<span class="pc-state">Chờ VJ lưu kịch bản</span>`;
  return `<p class="pc-line">Kịch bản: ${state} <small>· Người duyệt: ${who}</small></p>${status==='Không duyệt'&&x.script_approval_feedback?`<p class="pc-line"><small>Yêu cầu sửa: ${esc(x.script_approval_feedback)}</small></p>`:''}`;
 }
 function block(x){
  if(String(x.stage)==='deleted')return '';
  const type=typeOf(x),editable=canEdit(x)&&String(x.stage)!=='published',waiting=x.script_review==='reviewer'&&String(x.script_reviewer_id)===me()&&x.script_url&&!x.script_approval;
  let html=`<div class="pc-block" data-pc="${esc(x.id)}"><p class="pc-line">Dạng nội dung: <b>${type==='booking'?'Booking':'Nuôi kênh'}</b></p>${scriptLine(x)}`;
  if(waiting)html+=`<div class="pc-review"><p class="pc-line"><b>Bạn được chọn duyệt kịch bản này.</b> <a href="${esc(x.script_url)}" target="_blank" rel="noopener">Mở kịch bản ↗</a></p><textarea data-pc-note rows="2" maxlength="1000" placeholder="Ghi chú (bắt buộc khi yêu cầu sửa)"></textarea><div class="actions"><button type="button" data-pc-decide="approve">Duyệt kịch bản</button><button type="button" class="danger" data-pc-decide="revise">Yêu cầu sửa</button></div></div>`;
  if(editable)html+=`<details><summary>Đổi Dạng nội dung</summary><form data-pc-type><div class="pc-options" role="radiogroup" aria-label="Dạng nội dung">${TYPES.map(([k,l])=>`<label><input type="radio" name="pc_type_${esc(x.id)}" value="${k}" ${k===type?'checked':''}>${l}</label>`).join('')}</div><small class="muted">Booking: tên tự thêm "Booking - "; Nuôi kênh: tự bỏ tiền tố.</small><button>Lưu Dạng nội dung</button></form></details>`;
  if(editable&&!String(x.raw_url||'').trim())html+=`<details><summary>Đổi cách duyệt kịch bản</summary><form data-pc-review>${reviewFields(x.script_review,x.script_reviewer_id,'pc_review_'+esc(x.id))}<button>Lưu cách duyệt</button></form></details>`;
  return html+'</div>';
 }
 function decorateCards(){
  const items=approvalFocus?[approvalFocus.item]:state.productionPage?.items||state.productionItems||[];
  $('screen').querySelectorAll('.production-item').forEach((card,i)=>{
   const x=items[i];if(!x||card.querySelector('.pc-block'))return;
   if(typeOf(x)==='booking'){const h=card.querySelector('.compact-task-heading h2')||card.querySelector('h2');if(h&&!h.querySelector('.pc-badge'))h.insertAdjacentHTML('beforeend','<span class="pc-badge">Booking</span>');}
   const body=card.querySelector('.task-expanded')||card;body.insertAdjacentHTML('beforeend',block(x));
   const root=body.querySelector('.pc-block');if(!root)return;
   root.querySelectorAll('[data-pc-decide]').forEach(b=>b.onclick=()=>{const decision=b.dataset.pcDecide,note=String(root.querySelector('[data-pc-note]')?.value||'').trim();if(decision==='revise'&&!note){msg('Cần ghi rõ nội dung cần sửa.',true);root.querySelector('[data-pc-note]')?.focus();return;}run('decideScriptReview',x.id,decision,note,x.script_url);});
   const typeForm=root.querySelector('[data-pc-type]');if(typeForm)typeForm.onsubmit=e=>{e.preventDefault();const value=typeForm.querySelector('input:checked')?.value;if(value)run('setProductionContentType',x.id,value);};
   const reviewForm=root.querySelector('[data-pc-review]');if(reviewForm){const name='pc_review_'+x.id;bindReview(reviewForm,name);reviewForm.onsubmit=e=>{e.preventDefault();const mode=reviewForm.querySelector(`[name="${name}"]:checked`)?.value,reviewer=reviewForm.querySelector('[name="script_reviewer_id"]').value;if(mode==='reviewer'&&!reviewer){msg('Hãy chọn người duyệt kịch bản.',true);return;}run('setProductionScriptReview',x.id,{script_review:mode,script_reviewer_id:mode==='reviewer'?reviewer:''});};}
  });
 }
 function decorateForm(){
  const form=$('productionForm');if(!form||form.querySelector('.pc-fieldset'))return;
  const title=form.elements.namedItem('title')?.closest('label');if(!title)return;
  title.insertAdjacentHTML('afterend',`<fieldset class="pc-fieldset"><legend>Dạng Nội Dung *</legend><div class="pc-options" role="radiogroup" aria-label="Dạng Nội Dung">${TYPES.map(([k,l],i)=>`<label><input type="radio" name="content_type" value="${k}" ${i===0?'checked':''} required>${l}</label>`).join('')}</div><small data-pc-preview>Tên lưu như bạn nhập.</small></fieldset>`);
  const shoot=form.elements.namedItem('shoot_at')?.closest('label');
  (shoot||form.querySelector('button:last-of-type')).insertAdjacentHTML('beforebegin',`<fieldset class="pc-fieldset pc-script"><legend>Duyệt kịch bản</legend>${reviewFields('none','','script_review')}<small>Không cần duyệt: VJ lưu kịch bản xong là được đi quay, lưu Raw và bàn giao Editor. Chọn người duyệt: phải được duyệt mới lưu Raw/Voice và bàn giao.</small></fieldset>`);
  bindReview(form.querySelector('.pc-script'),'script_review');
  const preview=()=>{const t=String(form.elements.namedItem('title').value||'').trim(),booking=form.querySelector('[name="content_type"]:checked')?.value==='booking';form.querySelector('[data-pc-preview]').textContent=booking?'Tên lưu: '+(t?(startsBooking(t)?t:'Booking - '+t):'Booking - …'):'Tên lưu như bạn nhập.';};
  form.elements.namedItem('title').addEventListener('input',preview);form.querySelectorAll('[name="content_type"]').forEach(r=>r.addEventListener('change',preview));
 }
 function decorateFilter(){
  const screen=$('screen');if(screen.querySelector('.pc-type-filter')||approvalFocus)return;
  const current=window._productionContentType||'',label=(TYPES.find(([k])=>k===current)||[])[1];
  const html=`<div class="pc-type-filter"><small>Dạng nội dung</small><div class="chips" role="group" aria-label="Dạng nội dung">${[['','Tất cả'],...TYPES].map(([k,l])=>`<button type="button" class="chip ${current===k?'on':''}" data-pc-filter="${k}" aria-pressed="${current===k}">${l}</button>`).join('')}</div></div>`;
  // workspace.js moves search and date filters into "Tìm kiếm & bộ lọc"; the type filter joins them there.
  const body=screen.querySelector('.production-filter-body'),chips=screen.querySelector('[data-prod-filter]')?.closest('.chips');
  if(body)body.insertAdjacentHTML('afterbegin',html);else if(chips)chips.insertAdjacentHTML('afterend',html);else return;
  if(label){const small=screen.querySelector('.production-filter-panel summary small');if(small)small.textContent='Đang lọc · '+label;}
  screen.querySelectorAll('[data-pc-filter]').forEach(b=>b.onclick=()=>{window._productionContentType=b.dataset.pcFilter;loadProductionPage(0,false,true);});
 }
 if(typeof productionView==='function'){
  const previous=productionView;
  productionView=function(){const out=previous.apply(this,arguments);try{if(tab==='production'&&state){decorateForm();decorateFilter();decorateCards();}}catch(e){console.error(e);}return out;};
 }
 // The create form keeps its own submit handler; the two new choices are added to the request here.
 if(typeof run==='function'){
  const previousRun=run;
  run=function(method,...args){
   if(method==='createProductionItem'&&args[0]&&typeof args[0]==='object'){
    const form=$('productionForm');
    if(form){
     const mode=form.querySelector('[name="script_review"]:checked')?.value||'none',reviewer=form.querySelector('[name="script_reviewer_id"]')?.value||'';
     if(mode==='reviewer'&&!reviewer){msg('Hãy chọn người duyệt kịch bản.',true);return;}
     args[0]={...args[0],content_type:form.querySelector('[name="content_type"]:checked')?.value||'channel',script_review:mode,script_reviewer_id:mode==='reviewer'?reviewer:''};
    }
   }
   return previousRun.call(this,method,...args);
  };
 }
})();
