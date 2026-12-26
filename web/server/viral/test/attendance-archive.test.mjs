import test from 'node:test';
import assert from 'node:assert/strict';
import {archiveCandidates,rawRows,parseRaw,reportRows,preparePrune,overlayAttendance,selectArchive,hash,vnDay} from '../attendance-archive.mjs';
import {createRuntime,initializeData} from '../runtime.mjs';
const h=['id','telegram_id','date','check_in','check_out','work_minutes','late_minutes','in_context','out_context'];
const row=(id,date='2026-10-26',end='2026-10-26T10:00:00Z',context='')=>[id,'123',date,'2026-10-26T01:00:00Z',end,450,0,context,''];
function fixture(){return {books:{main:{Attendance:[h,row('done'),row('today','2026-10-27'),row('open','2026-10-26',''),row('pending','2026-10-26',undefined,JSON.stringify({status:'pending'})),row('invalid','2026-10-26',undefined,'{')],'Chấm công HR':[['Ngày'],['old']]}}};}
test('only historical, checked-out, approved rows can leave live state',()=>{
 assert.deepEqual(archiveCandidates(fixture().books.main.Attendance,'2026-10-27').map(r=>r[0]),['done']);
 assert.equal(vnDay(new Date('2026-10-26T18:00:00Z')),'2026-10-27');
});
test('raw backup round-trips all values and catches changed values/IDs',()=>{
 const grid=fixture().books.main.Attendance,raw=rawRows(grid);assert.deepEqual(parseRaw(raw),grid);
 const edited=structuredClone(raw);edited[2][1]='[]';assert.throws(()=>parseRaw(edited));
 const id=structuredClone(raw);id[2][0]='other';assert.throws(()=>parseRaw(id));
 assert.throws(()=>rawRows([h,row('x'),row('x')]));
});
test('prune requires exact readback and leaves input, open/pending/today untouched',()=>{
 const data=fixture(),before=structuredClone(data),grid=data.books.main.Attendance;
 const result=preparePrune(data,grid,'2026-10-27');
 assert.equal(result.moved,1);assert.equal(result.retained,4);assert.deepEqual(data,before);
 assert.deepEqual(selectArchive(grid,result.next.attendanceArchive),[h,row('done')]);
 assert.equal(result.next.books.main['Chấm công HR'].length,1);
 const stale=structuredClone(grid);stale[1][5]=451;assert.throws(()=>preparePrune(data,stale,'2026-10-27'));
});
test('runtime can read archived records without persisting them again',()=>{
 const data=fixture(),grid=data.books.main.Attendance,result=preparePrune(data,grid,'2026-10-27');
 const archive=selectArchive(grid,result.next.attendanceArchive),view=overlayAttendance(result.next,archive);
 assert.equal(view.input.books.main.Attendance.length,6);
 const output=structuredClone(view.input);output.books.main.Attendance.push(row('new','2026-10-28'));
 const persisted=view.strip(output);
 assert.equal(persisted.books.main.Attendance.some(r=>r[0]==='done'),false);
 assert.equal(persisted.books.main.Attendance.some(r=>r[0]==='new'),true);
 const edited=structuredClone(view.input);edited.books.main.Attendance.find(r=>r[0]==='done')[5]=123;assert.throws(()=>view.strip(edited));
});
test('repeat pruning is idempotent, existing archive integrity stays required',()=>{
 const data=fixture(),grid=data.books.main.Attendance,first=preparePrune(data,grid,'2026-10-27');
 const second=preparePrune(first.next,grid,'2026-10-27');assert.equal(second.moved,0);assert.equal(second.archived,1);
 assert.equal(hash(second.next.books.main.Attendance),hash(first.next.books.main.Attendance));
 const corrupt=structuredClone(grid);corrupt[1][5]=0;assert.throws(()=>preparePrune(first.next,corrupt,'2026-10-27'));
});
test('report resolves names, preserves stored minutes, converts UTC and marks unmatched people',()=>{
 const people=[['telegram_id','name','employee_code','department'],['123','Nhân viên A','NV01','Content']];
 const report=reportRows([h,row('done'),[...row('missing')].map((v,i)=>i===1?'456':v)],people);
 const a=report.find(r=>r[11]==='done');assert.equal(a[2],'Nhân viên A');assert.equal(a[4],'08:00:00');assert.equal(a[5],'17:00:00');assert.equal(a[7],450);
 assert.equal(report.find(r=>r[11]==='missing')[2],'Chưa đối chiếu tên');
});
test('actual monthly performance and attendance reports stay identical after archiving',()=>{
 const data=initializeData();
 data.books.main.Employees=[['telegram_id','name','department','role','active'],['123','Nhân viên A','Content','employee',true],['999','Giám đốc','Content','director',true]];
 data.books.main.Attendance=[h,row('done')];
 const settings=data.books.main.Settings,field=settings.find(r=>r[0]==='field_attendance_enabled');if(field)field[1]='true';else settings.push(['field_attendance_enabled','true']);
 const full=createRuntime(data,{employeeId:'999'}),beforePerf=full.run('performance_',['2026-10'],true),beforeReport=full.run('fieldAttendanceReport',['supabase','2026-10']);
 const pruned=preparePrune(data,data.books.main.Attendance,'2026-10-27'),view=overlayAttendance(pruned.next,selectArchive(data.books.main.Attendance,pruned.next.attendanceArchive));
 const daily=createRuntime(pruned.next,{employeeId:'999'});
 assert.equal(JSON.stringify(daily.run('performance_',['2026-10'],true)),JSON.stringify(beforePerf));
 const runtime=createRuntime(view.input,{employeeId:'999'});
 assert.equal(JSON.stringify(runtime.run('performance_',['2026-10'],true)),JSON.stringify(beforePerf));
 assert.equal(JSON.stringify(runtime.run('fieldAttendanceReport',['supabase','2026-10'])),JSON.stringify(beforeReport));
 view.strip(runtime.data);assert.equal(runtime.data.books.main.Attendance.length,1);
});

// ---- Khoảng ngày: kiểm tra, đồng bộ và chuyển theo "Từ ngày – Đến ngày" ----
import {archiveBlocker,archiveCheck,parseRange,upsertRaw,syncAttendanceRange,parseRawOrEmpty} from '../attendance-archive.mjs';
const ctx=(status,mode='office')=>JSON.stringify({status,mode});
const at=(id,date,{tg='123',out=true,inCtx='',outCtx=''}={})=>[id,tg,date,date+'T01:00:00Z',out?date+'T10:00:00Z':'',450,0,inCtx,outCtx];
function rangeData(){
 return {books:{main:{Employees:[['telegram_id','name','department'],['123','Nguyễn An','Content'],['456','Trần Bình','Media']],
  Attendance:[h,at('oct01','2026-10-01'),at('oct15','2026-10-15',{tg:'456'}),at('oct20-open','2026-10-20',{out:false}),at('oct21-shoot','2026-10-21',{tg:'456',inCtx:ctx('pending','shoot')}),
   at('oct22-office','2026-10-22',{outCtx:ctx('pending')}),at('oct23-info','2026-10-23',{inCtx:ctx('needs_info')}),at('oct24-bad','2026-10-24',{inCtx:'{'}),at('nov02','2026-11-02'),at('nov30-today','2026-11-30')]}}};
}

test('blocker reasons match the unchanged eligibility rule exactly',()=>{
 const data=rangeData(),grid=data.books.main.Attendance,obj=r=>Object.fromEntries(h.map((k,i)=>[k,r[i]]));
 const reasons=Object.fromEntries(grid.slice(1).map(r=>[r[0],archiveBlocker(obj(r),'2026-11-30')]));
 assert.equal(reasons.oct01,null);assert.equal(reasons['oct20-open'].code,'no_out');assert.equal(reasons['nov30-today'].code,'today');
 assert.equal(reasons['oct21-shoot'].label,'Đi quay chờ xác nhận (giờ vào)');assert.equal(reasons['oct22-office'].label,'Chấm công chờ xác nhận (giờ ra)');
 assert.equal(reasons['oct23-info'].label,'Chờ bổ sung thông tin (giờ vào)');assert.equal(reasons['oct24-bad'].code,'context');
 // archiveCandidates is exactly "no blocker", and the original fixture still behaves the same.
 assert.deepEqual(archiveCandidates(grid,'2026-11-30').map(r=>r[0]),['oct01','oct15','nov02']);
 for(const r of fixture().books.main.Attendance.slice(1))assert.equal(!archiveBlocker(obj(r),'2026-10-27'),r[0]==='done');
});

test('date range is validated on the server: order, real dates, at most 92 days',()=>{
 assert.deepEqual(parseRange('2026-10-01','2026-10-31'),{from:'2026-10-01',to:'2026-10-31',days:31});
 assert.equal(parseRange('2026-09-01','2026-12-01').days,92);
 assert.throws(()=>parseRange('2026-09-01','2026-12-02'),/tối đa 92 ngày/);
 assert.throws(()=>parseRange('2026-11-30','2026-11-01'),/Từ ngày phải trước/);
 assert.throws(()=>parseRange('2026-02-31','2026-03-01'),/hợp lệ/);
 assert.throws(()=>parseRange('01/11/2026','30/11/2026'),/hợp lệ/);assert.throws(()=>parseRange(undefined,'2026-11-01'));
});

test('check: counts in range, Sheet presence, eligible and blocked rows with names',()=>{
 const data=rangeData(),live=data.books.main.Attendance;
 const raw=[h,live[1],[...live[2]].map((v,i)=>i===5?999:v)]; // oct01 identical, oct15 outdated
 const c=archiveCheck(data,raw,parseRange('2026-10-01','2026-10-31'),'2026-11-30');
 assert.equal(c.total,7);assert.equal(c.onSheet,1);assert.equal(c.outdated,1);assert.equal(c.missing,5);assert.equal(c.eligible,2);
 assert.deepEqual(c.blocked,{today:0,no_out:1,approval:3,other:1});
 assert.deepEqual(c.blockedRows.map(r=>[r.name,r.date]),[['Nguyễn An','2026-10-20'],['Nguyễn An','2026-10-22'],['Nguyễn An','2026-10-23'],['Nguyễn An','2026-10-24'],['Trần Bình','2026-10-21']]);
 const nov=archiveCheck(data,null,parseRange('2026-11-01','2026-11-30'),'2026-11-30');
 assert.equal(nov.total,2);assert.equal(nov.sheetChecked,false);assert.equal(nov.blocked.today,1);assert.equal(nov.eligible,1);
});

test('upsert by attendance ID is idempotent, keeps other rows and rejects a changed column layout',()=>{
 const live=rangeData().books.main.Attendance,ids=['oct01','oct15'];
 const first=upsertRaw(null,live,ids);assert.deepEqual(first.grid.map(r=>r[0]),['id','oct01','oct15']);assert.equal(first.added,2);
 const again=upsertRaw(first.grid,live,ids);assert.deepEqual(again.grid,first.grid);assert.deepEqual([again.added,again.updated,again.unchanged],[0,0,2]);
 const edited=structuredClone(live);edited[1][5]=500;
 const upd=upsertRaw(first.grid,edited,['oct01','nov02']);
 assert.deepEqual(upd.grid.map(r=>r[0]),['id','oct01','oct15','nov02'],'updated in place, new row appended');assert.equal(upd.grid[1][5],500);assert.deepEqual([upd.added,upd.updated],[1,1]);
 assert.throws(()=>upsertRaw([[...h,'extra'],[...live[1],'x']],live,ids),/Cấu trúc công/);
});

/** In-memory Google Sheet with the "Chấm công" and "Dữ liệu gốc" tabs. */
function fakeSheet({corruptReadback=false,report='Chấm công',raw='Dữ liệu gốc',extra=[],fileName='Chấm công'}={}){
 const tabs={[report]:{sheetId:1,cells:[]},[raw]:{sheetId:2,cells:[]}},calls=[],ranges=[];
 extra.forEach((t,i)=>tabs[t]={sheetId:10+i,cells:[]});
 const byId=id=>Object.values(tabs).find(t=>t.sheetId===id);
 const request=async(path,body)=>{
  calls.push({path,body});
  if(path.includes('?fields='))return {properties:{title:fileName},sheets:Object.entries(tabs).map(([title,t])=>({properties:{title,sheetId:t.sheetId,gridProperties:{rowCount:Math.max(1000,t.cells.length),columnCount:26}}}))};
  if(path.includes('/values/')){const tab=decodeURIComponent(path.split('/values/')[1].split('?')[0]).replace(/^'(.*)'!.*$/,'$1').replaceAll("''","'");ranges.push(tab);
   if(!tabs[tab])throw Error('Unable to parse range: '+tab);const values=structuredClone(tabs[tab].cells);if(corruptReadback&&values[2])values[2][1]='[]';return {values};}
  for(const r of body?.requests||[])if(r.updateCells){const t=byId(r.updateCells.start.sheetId);r.updateCells.rows.forEach((row,i)=>{t.cells[r.updateCells.start.rowIndex+i]=row.values.map(v=>v.userEnteredValue.numberValue??v.userEnteredValue.stringValue);});}
  return {};
 };
 return {request,tabs,calls,ranges,raw:()=>parseRawOrEmpty(tabs[raw].cells)};
}

test('sync copies only the range, twice without duplicates, and keeps earlier rows',async()=>{
 const data=rangeData(),sheet=fakeSheet();
 const oct=await syncAttendanceRange(data,parseRange('2026-10-01','2026-10-31'),{request:sheet.request});
 assert.equal(oct.synced,7);assert.equal(oct.added,7);assert.equal(sheet.raw().length-1,7);
 const repeat=await syncAttendanceRange(data,parseRange('2026-10-01','2026-10-31'),{request:sheet.request});
 assert.deepEqual([repeat.added,repeat.updated,repeat.unchanged],[0,0,7]);assert.equal(sheet.raw().length-1,7,'no duplicate rows');
 const nov=await syncAttendanceRange(data,parseRange('2026-11-01','2026-11-30'),{request:sheet.request});
 assert.equal(nov.synced,2,'today is copied too (copy only)');assert.equal(sheet.raw().length-1,9);
 assert.equal(sheet.tabs['Chấm công'].cells.length,10,'report tab keeps its columns and has one row per record');
 assert.deepEqual(sheet.tabs['Chấm công'].cells[0],REPORT_HEADERS_EXPECTED);
});
const REPORT_HEADERS_EXPECTED=['Ngày','Mã NV','Họ tên','Bộ phận','Giờ vào','Giờ ra','Muộn (phút)','Làm việc (phút)','Địa điểm','Trạng thái duyệt','Ghi chú','ID chấm công','Telegram ID'];

test('archive in a range: write, read back, then remove only verified eligible rows of that range',async()=>{
 const data=rangeData(),sheet=fakeSheet(),range=parseRange('2026-10-01','2026-10-31');
 const copied=await syncAttendanceRange(data,range,{request:sheet.request});
 const result=preparePrune(data,copied.grid,'2026-11-30',range);
 assert.deepEqual(result.ids.sort(),['oct01','oct15']);assert.equal(result.moved,2);
 const left=result.next.books.main.Attendance.slice(1).map(r=>r[0]);
 assert.ok(left.includes('nov02'),'eligible rows outside the range stay');assert.ok(left.includes('oct20-open')&&left.includes('oct21-shoot'),'blocked rows stay');
 assert.deepEqual(result.next.attendanceArchive.range,{from:'2026-10-01',to:'2026-10-31'});
 // Next month: earlier archived rows must still be on the Sheet, and are never rewritten.
 const nov=await syncAttendanceRange(result.next,parseRange('2026-11-01','2026-11-30'),{request:sheet.request});
 const second=preparePrune(result.next,nov.grid,'2026-11-30',parseRange('2026-11-01','2026-11-30'));
 assert.deepEqual(second.ids,['nov02']);assert.equal(second.archived,3);
 assert.deepEqual(selectArchive(nov.grid,second.next.attendanceArchive).slice(1).map(r=>r[0]).sort(),['nov02','oct01','oct15']);
});

test('a bad read-back stops before anything is removed; a missing archive on the Sheet stops the sync',async()=>{
 const data=rangeData(),range=parseRange('2026-10-01','2026-10-31');
 await assert.rejects(syncAttendanceRange(data,range,{request:fakeSheet({corruptReadback:true}).request}),/Dữ liệu gốc đã thay đổi|Đối chiếu/);
 const sheet=fakeSheet(),copied=await syncAttendanceRange(data,range,{request:sheet.request}),pruned=preparePrune(data,copied.grid,'2026-11-30',range);
 await assert.rejects(syncAttendanceRange(pruned.next,range,{request:fakeSheet().request}),/công đã lưu trữ/);
 const stale=structuredClone(copied.grid);stale[1][5]=1;assert.throws(()=>preparePrune(data,stale,'2026-11-30',range));
});

// ---- Tên tab: chuẩn hóa Unicode NFC, bỏ khoảng trắng đầu/cuối, không phân biệt hoa thường; giữ dấu ----
import {tabKey,matchTabs,missingTabsMessage,REPORT_SHEET,RAW_SHEET,ATTENDANCE_SHEET_ID} from '../attendance-archive.mjs';
const meta=(titles,fileName='Chấm công')=>({properties:{title:fileName},sheets:titles.map((title,i)=>({properties:{title,sheetId:i+1}}))});

test('tab names match across Unicode forms, stray spaces and case, but never without accents',()=>{
 const nfd='Dữ liệu gốc'.normalize('NFD');assert.notEqual(nfd,'Dữ liệu gốc');
 assert.equal(tabKey(nfd),tabKey(RAW_SHEET));
 assert.equal(tabKey('  Dữ liệu gốc  '),tabKey(RAW_SHEET));assert.equal(tabKey('DỮ LIỆU GỐC'),tabKey(RAW_SHEET));assert.equal(tabKey('chấm CÔNG\u00a0'),tabKey(REPORT_SHEET));
 assert.notEqual(tabKey('Du lieu goc'),tabKey(RAW_SHEET),'accents are kept');assert.notEqual(tabKey('Chấm công HR'),tabKey(REPORT_SHEET));
 const m=matchTabs(meta([' CHẤM CÔNG',nfd+' ','Tổng hợp']),[REPORT_SHEET,RAW_SHEET]);
 assert.deepEqual(m.missing,[]);assert.equal(m.found[REPORT_SHEET].title,' CHẤM CÔNG');assert.equal(m.found[RAW_SHEET].title,nfd+' ','the real title is kept for API ranges');
});

test('missing or ambiguous tabs: message names the file, its ID, the missing tab and every tab found',()=>{
 const m=matchTabs(meta(['Chấm công','Du lieu goc','Trang tính1'],'Chấm công 2026'),[REPORT_SHEET,RAW_SHEET]);
 assert.deepEqual(m.missing,[RAW_SHEET]);
 assert.equal(missingTabsMessage(m),'File "Chấm công 2026" (ID '+ATTENDANCE_SHEET_ID+') thiếu tab: "Dữ liệu gốc". Các tab hiện có: "Chấm công", "Du lieu goc", "Trang tính1".');
 const empty=matchTabs({sheets:[]},[REPORT_SHEET]);assert.match(missingTabsMessage(empty),/thiếu tab: "Chấm công"\. Các tab hiện có: \(không có tab nào\)\./);
 const dup=matchTabs(meta(['Chấm công','chấm công ','Dữ liệu gốc']),[REPORT_SHEET,RAW_SHEET]);
 assert.deepEqual(dup.duplicates,[{name:REPORT_SHEET,titles:['Chấm công','chấm công ']}]);assert.match(missingTabsMessage(dup),/nhiều tab trùng tên/);
});

test('sync finds tabs written differently and reads/writes them by their real titles; a missing tab stops before writing',async()=>{
 const report=' CHẤM CÔNG ',raw='Dữ liệu gốc'.normalize('NFD'),sheet=fakeSheet({report,raw});
 const out=await syncAttendanceRange(rangeData(),parseRange('2026-10-01','2026-10-31'),{request:sheet.request});
 assert.equal(out.synced,7);assert.ok(sheet.ranges.length>=2&&sheet.ranges.every(t=>t===raw),'values read from the real tab title');
 assert.equal(sheet.tabs[report].cells.length,8,'report tab written');
 const errors=[],original=console.error;console.error=(...a)=>errors.push(a);
 try{
  const bad=fakeSheet({raw:'Du lieu goc',fileName:'Chấm công 2026'});
  await assert.rejects(syncAttendanceRange(rangeData(),parseRange('2026-10-01','2026-10-31'),{request:bad.request}),
   new RegExp('^Error: File "Chấm công 2026" \\(ID '+ATTENDANCE_SHEET_ID+'\\) thiếu tab: "Dữ liệu gốc"\\. Các tab hiện có: "Chấm công", "Du lieu goc"\\.$'));
  assert.ok(!bad.calls.some(c=>c.body),'nothing written');
  const [tag,info]=errors[0];assert.equal(tag,'attendance_sheet_tabs_mismatch');
  assert.deepEqual(info.tabs,['Chấm công','Du lieu goc']);assert.deepEqual(info.missing,[RAW_SHEET]);assert.equal(info.fileName,'Chấm công 2026');assert.equal(info.sheetId,ATTENDANCE_SHEET_ID);
 }finally{console.error=original;}
});
