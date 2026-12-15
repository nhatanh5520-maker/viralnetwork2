import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {JSDOM} from 'jsdom';

const items=[
 {id:'p1',title:'Chưa bàn giao',department:'Content',created_by:'9',vj_ids:['3'],editor_ids:['5'],stage:'shoot',edit_mode:'editor',self_switch_phase:'not_handed'},
 {id:'p2',title:'Chờ nhận',department:'Content',created_by:'9',vj_ids:['3'],editor_ids:['5'],stage:'edit',edit_mode:'editor',self_switch_phase:'waiting',editor_handoff_at:new Date(Date.now()-3*86400000).toISOString()},
 {id:'p3',title:'Đang dựng',department:'Content',created_by:'9',vj_ids:['3'],editor_ids:['5'],stage:'edit',edit_mode:'editor',self_switch_phase:'editing'},
];
function setup(user,candidates){
 const dom=new JSDOM('<div id="screen"></div>',{url:'https://app.test',runScripts:'outside-only'}),w=dom.window,runs=[],calls=[];
 w.eval(`var state={user:${JSON.stringify(user)},productionPage:{items:${JSON.stringify(items)}}},tab='production',approvalFocus=null;var $=id=>document.getElementById(id);function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}function msg(){}
  function productionView(){$('screen').innerHTML='<details class="production-filter-panel"></details>'+state.productionPage.items.map(x=>'<div class="production-item"><h2>'+esc(x.title)+'</h2><div class="task-expanded"></div></div>').join('');}
  function editorProgressMarkup(x){return '<div class="editor-progress"></div>';}function loadProductionPage(){}`);
 w.run=(...a)=>{runs.push(JSON.parse(JSON.stringify(a)));};w.confirm=()=>true;w.call=async(method,arg)=>{calls.push([method,arg]);if(method==='selfSwitchCandidates')return candidates;return {ok:true,converted:[{id:'p1'}],skipped:[{id:'p3',title:'Đang dựng',reason:'cần lý do'}]};};
 w.eval(fs.readFileSync('public/viral/production-self-switch.js','utf8'));
 const tick=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};
 return {w,runs,calls,tick,cards:()=>[...w.document.querySelectorAll('.production-item')]};
}
test('per-task buttons follow the rules: Leader all three, VJ only "Tự dựng" on a waiting task, Editor "Nhận Raw"',()=>{
 const lead=setup({id:'1',role:'leader',department:'Content'});lead.w.productionView();
 const [c1,c2,c3]=lead.cards();
 assert.ok(c1.querySelector('[data-ps-switch]'));assert.match(c2.querySelector('[data-ps-switch]').textContent,/Chuyển sang VJ tự dựng/);assert.match(c2.textContent,/chờ 3 ngày/);
 assert.ok(c3.querySelector('[data-ps-revoke]'),'Leader: thu hồi with reason');
 c2.querySelector('[data-ps-switch]').click();assert.deepEqual(lead.runs[0],['convertToSelfEdit','p2',{expected_phase:'waiting'}]);
 const f=c3.querySelector('[data-ps-revoke]');f.elements.namedItem('reason').value='Quá tải';f.dispatchEvent(new lead.w.Event('submit',{cancelable:true}));
 assert.deepEqual(lead.runs[1],['convertToSelfEdit','p3',{reason:'Quá tải',expected_phase:'editing'}]);
 lead.w.close();
 const vj=setup({id:'3',role:'employee',department:'Content'});vj.w.productionView();
 const [v1,v2,v3]=vj.cards();
 assert.equal(v1.querySelector('[data-ps-switch]'),null);assert.match(v2.querySelector('[data-ps-switch]').textContent,/Tự dựng task này/);assert.equal(v3.querySelector('[data-ps-switch],[data-ps-revoke]'),null);
 assert.equal(vj.w.document.querySelector('.ps-open'),null,'no bulk screen for a VJ');
 vj.w.close();
 const ed=setup({id:'5',role:'employee',department:'Media'});ed.w.productionView();
 const accept=ed.cards()[1].querySelector('[data-ps-accept]');assert.ok(accept);accept.click();assert.deepEqual(ed.runs[0],['acceptEditorRaw','p2']);
 assert.match(ed.w.editorProgressMarkup({...items[1]}),/Nhận Raw/);assert.doesNotMatch(ed.w.editorProgressMarkup({...items[2]}),/Nhận Raw/);
 ed.w.close();
});
test('bulk screen: list with phase and waiting days, reason required for "Editor đang dựng", result shown',async()=>{
 const list={ok:true,can_convert:true,projects:['VN - Viral'],vjs:[{id:'3',name:'Vy'}],items:[
  {id:'p2',title:'Chờ nhận',project:'VN - Viral',vj_ids:['3'],vj:'Vy',editor:'Em',phase:'waiting',phase_label:'Chờ Editor nhận',waiting_days:3},
  {id:'p3',title:'Đang dựng',project:'VN - Viral',vj_ids:['3'],vj:'Vy',editor:'Em',phase:'editing',phase_label:'Editor đang dựng',waiting_days:null}]};
 const x=setup({id:'1',role:'leader',department:'Content'},list),{w}=x;w.productionView();
 w.document.querySelector('.ps-open').click();await x.tick();
 const modal=w.document.querySelector('.ps-modal');assert.match(modal.textContent,/Đã chờ 3 ngày/);assert.equal(modal.querySelectorAll('[data-ps-pick]').length,2);
 modal.querySelector('[data-ps-all]').click();
 assert.ok(w.document.querySelector('[data-ps-reason]'),'reason asked when an editing task is picked');
 w.document.querySelector('[data-ps-run]').click();await x.tick();
 assert.equal(x.calls.filter(c=>c[0]==='convertToSelfEditBatch').length,0,'no call without a reason');
 const r=w.document.querySelector('[data-ps-reason]');r.value='Dồn việc';r.dispatchEvent(new w.Event('input'));
 w.document.querySelector('[data-ps-run]').click();await x.tick();
 const batch=x.calls.find(c=>c[0]==='convertToSelfEditBatch')[1];
 assert.deepEqual([...batch.ids],['p2','p3']);assert.equal(batch.reason,'Dồn việc');assert.equal(batch.expected.p2,'waiting');
 assert.match(w.document.querySelector('.ps-result').textContent,/Đã chuyển 1 task.*Bỏ qua 1 task.*Đang dựng: cần lý do/s);
 const phase=w.document.querySelector('[data-ps-f="phase"]');phase.value='waiting';phase.dispatchEvent(new w.Event('change'));await x.tick();
 assert.equal(x.calls.at(-1)[1].phase,'waiting');
 w.close();
 const dir=setup({id:'8',role:'director',department:'BGĐ'},{...list,can_convert:false});dir.w.productionView();
 assert.equal(dir.w.document.querySelector('[data-ps-switch]'),null);dir.w.document.querySelector('.ps-open').click();await dir.tick();
 assert.equal(dir.w.document.querySelector('[data-ps-run]'),null);assert.match(dir.w.document.querySelector('.ps-modal').textContent,/chỉ xem/);
 dir.w.close();
});
