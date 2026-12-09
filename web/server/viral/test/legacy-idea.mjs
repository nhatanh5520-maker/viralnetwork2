// Test helper: turns a task into one created BEFORE the "no Idea approval" change, still waiting
// at the Idea step (or rejected with decision='Không duyệt'). Used by tests of the old approval paths.
export function asWaitingIdea(data,id,{approver='',decision=''}={}){
 const t=data.books.main.ProductionItems,h=t[0],r=t.find(row=>String(row[0])===String(id));
 if(!r)throw Error('No task '+id);
 const set=(k,v)=>{const i=h.indexOf(k);if(i>=0)r[i]=v;};
 set('stage','brief');set('idea_approval',decision);set('idea_approval_reviewer','');set('idea_approval_reviewed_at','');set('idea_approval_feedback',decision?'Cần sửa phần mở đầu':'');
 if(approver)set('approver_id',approver);
 const pm=h.indexOf('performance_milestones');if(pm>=0&&r[pm]){try{const e=JSON.parse(r[pm]);delete e.idea;r[pm]=JSON.stringify(e);}catch{}}
 return data;
}
