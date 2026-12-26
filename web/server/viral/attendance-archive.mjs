import {createHash} from 'node:crypto';

export const ATTENDANCE_SHEET_ID='1VNqrBFuLrte3zju7d0MzPoft0yzJwN8pHveJVh2t84w';
export const RAW_SHEET='Dữ liệu gốc';
export const REPORT_SHEET='Chấm công';
/**
 * Tab names are compared after Unicode NFC normalization, trimming and case folding. Vietnamese
 * accents are kept: "Dữ liệu gốc" never matches "Du lieu goc" or another tab.
 */
export const tabKey=name=>String(name??'').normalize('NFC').trim().toLocaleLowerCase('vi');
/** Finds the wanted tabs in a spreadsheets.get answer. Returns real titles/properties and what is missing. */
export function matchTabs(meta,wanted,sheetId=ATTENDANCE_SHEET_ID){
 const sheets=(meta?.sheets||[]).map(s=>s.properties).filter(Boolean),titles=sheets.map(p=>String(p.title??''));
 const found={},missing=[],duplicates=[];
 for(const name of wanted){
  const hits=sheets.filter(p=>tabKey(p.title)===tabKey(name));
  if(!hits.length)missing.push(name);else if(hits.length>1)duplicates.push({name,titles:hits.map(p=>String(p.title))});else found[name]=hits[0];
 }
 return {sheetId,fileName:String(meta?.properties?.title||''),titles,found,missing,duplicates};
}
const quoted=list=>list.length?list.map(t=>'"'+t+'"').join(', '):'(không có tab nào)';
/** Vietnamese error text for missing / ambiguous tabs; names are quoted so stray spaces show. */
export function missingTabsMessage(result){
 const file='"'+(result.fileName||'(không đọc được tên file)')+'" (ID '+result.sheetId+')';
 if(result.missing.length)return 'File '+file+' thiếu tab: '+quoted(result.missing)+'. Các tab hiện có: '+quoted(result.titles)+'.';
 return 'File '+file+' có nhiều tab trùng tên sau khi chuẩn hóa: '+result.duplicates.map(d=>quoted(d.titles)).join('; ')+'. Đổi tên để mỗi tên chỉ còn một tab. Các tab hiện có: '+quoted(result.titles)+'.';
}
export const REPORT_HEADERS=['Ngày','Mã NV','Họ tên','Bộ phận','Giờ vào','Giờ ra','Muộn (phút)','Làm việc (phút)','Địa điểm','Trạng thái duyệt','Ghi chú','ID chấm công','Telegram ID'];
export const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const object=(headers,row)=>Object.fromEntries(headers.map((key,i)=>[key,row[i]??'']));
const point=value=>value?(typeof value==='string'?JSON.parse(value):value):null;
export function vnDay(now=new Date()){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);}
export function checkGrid(grid){
 if(!Array.isArray(grid)||!Array.isArray(grid[0])||!['id','telegram_id','date','check_in','check_out'].every(k=>grid[0].includes(k)))throw Error('Thiếu cấu trúc chấm công.');
 const ids=new Set(),idCol=grid[0].indexOf('id');
 for(const row of grid.slice(1)){const id=String(row[idCol]??'');if(!id||ids.has(id)||!Array.isArray(row))throw Error('ID chấm công trống hoặc trùng.');ids.add(id);}
 return grid;
}
const blocker=(code,label)=>({code,label});
/**
 * Why a row cannot leave Supabase yet, or null when it may (same rules as before, never looser):
 * a date before today, check-in and check-out present and valid, stored minutes valid,
 * and every attendance confirmation (office or shoot) approved.
 */
export function archiveBlocker(r,before=vnDay()){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(String(r.date)))return blocker('date','Ngày công không hợp lệ');
 if(r.date>=before)return blocker('today','Ngày hôm nay hoặc tương lai');
 if(!r.check_in)return blocker('no_in','Thiếu giờ vào');
 if(!r.check_out)return blocker('no_out','Thiếu giờ ra');
 const a=new Date(r.check_in),b=new Date(r.check_out);
 if(!Number.isFinite(+a)||!Number.isFinite(+b)||b<a)return blocker('time','Giờ vào/ra không hợp lệ');
 if(!Number.isFinite(Number(r.work_minutes))||Number(r.work_minutes)<0)return blocker('minutes','Số phút làm việc không hợp lệ');
 for(const [k,side] of [['in_context','giờ vào'],['out_context','giờ ra']]){
  if(!r[k])continue;let p;
  try{p=point(r[k]);}catch{return blocker('context','Thông tin duyệt '+side+' bị lỗi');}
  if(p?.status!=='approved')return blocker('approval',p?.status==='needs_info'?'Chờ bổ sung thông tin ('+side+')':(p?.mode==='shoot'?'Đi quay chờ xác nhận':'Chấm công chờ xác nhận')+' ('+side+')');
 }
 return null;
}
export function archiveCandidates(grid,before=vnDay()){
 checkGrid(grid);return grid.slice(1).filter(row=>!archiveBlocker(object(grid[0],row),before));
}
const ISO=/^(\d{4})-(\d{2})-(\d{2})$/;
const validDay=value=>{const m=ISO.exec(String(value||''));if(!m)return false;const d=new Date(Date.UTC(+m[1],+m[2]-1,+m[3]));return d.toISOString().slice(0,10)===value;};
export const MAX_RANGE_DAYS=92;
/** Validates a "Từ ngày – Đến ngày" range (YYYY-MM-DD, Vietnam calendar days). Never trusts the browser. */
export function parseRange(from,to){
 if(!validDay(from)||!validDay(to))throw Error('Chọn Từ ngày và Đến ngày hợp lệ (dd/mm/yyyy).');
 if(from>to)throw Error('Từ ngày phải trước hoặc bằng Đến ngày.');
 const days=(Date.parse(to+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/86400000+1;
 if(days>MAX_RANGE_DAYS)throw Error('Khoảng ngày tối đa '+MAX_RANGE_DAYS+' ngày; hiện đang chọn '+days+' ngày.');
 return {from,to,days};
}
export const inRange=(date,range)=>!range||String(date)>=range.from&&String(date)<=range.to;
export const vnDate=iso=>String(iso).replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$3/$2/$1');
const BLOCK_GROUP={today:'today',no_out:'no_out',approval:'approval'};
/**
 * The "Kiểm tra" result for one range. raw: the Sheet's raw grid (or null when unread / empty).
 */
export function archiveCheck(data,raw,range,before=vnDay()){
 const live=data.books.main.Attendance;checkGrid(live);
 const idCol=live[0].indexOf('id'),people=new Map(((data.books.main.Employees||[]).slice(1)).map(r=>{const p=object(data.books.main.Employees[0],r);return [String(p.telegram_id),p];}));
 const rawMap=raw?new Map(raw.slice(1).map(r=>[String(r[raw[0].indexOf('id')]),r])):null,sameHeader=raw?hash(raw[0])===hash(live[0]):true;
 const out={range,before,total:0,eligible:0,sheetChecked:!!rawMap,onSheet:0,outdated:0,missing:0,blocked:{today:0,no_out:0,approval:0,other:0},blockedRows:[],archivedInRange:0};
 for(const row of live.slice(1)){
  const r=object(live[0],row);if(!inRange(r.date,range))continue;out.total++;
  if(rawMap){const onSheet=rawMap.get(String(row[idCol]));if(!onSheet)out.missing++;else if(sameHeader&&hash(onSheet)===hash(row))out.onSheet++;else out.outdated++;}
  const why=archiveBlocker(r,before);
  if(!why){out.eligible++;continue;}
  out.blocked[BLOCK_GROUP[why.code]||'other']++;
  const p=people.get(String(r.telegram_id));
  out.blockedRows.push({id:String(row[idCol]),date:String(r.date),name:p?.name||'Mã '+String(r.telegram_id),department:p?.department||'',reason:why.label,code:why.code});
 }
 out.blockedRows.sort((a,b)=>a.name.localeCompare(b.name,'vi')||a.date.localeCompare(b.date));
 if(out.blockedRows.length>1000){out.blockedRowsTruncated=out.blockedRows.length;out.blockedRows=out.blockedRows.slice(0,1000);}
 if(raw&&data.attendanceArchive?.ids?.length){const archived=new Set(data.attendanceArchive.ids),dateCol=raw[0].indexOf('date');for(const r of raw.slice(1))if(archived.has(String(r[raw[0].indexOf('id')]))&&inRange(r[dateCol],range))out.archivedInRange++;}
 return out;
}
/**
 * Idempotent upsert into the raw grid keyed by attendance ID: rows of `live` whose ID is in `ids`
 * replace the same ID in place, or are appended. Every other row (archived history included) stays as is.
 */
export function upsertRaw(existing,live,ids){
 checkGrid(live);const header=live[0],idCol=header.indexOf('id');
 if(existing){checkGrid(existing);if(hash(existing[0])!==hash(header))throw Error('Cấu trúc công trên Sheet khác Supabase. Dừng để tránh ghi lệch cột.');}
 const rows=new Map((existing||[header]).slice(1).map(r=>[String(r[existing?existing[0].indexOf('id'):idCol]),r])),wanted=new Set(ids.map(String));
 let added=0,updated=0,unchanged=0;
 for(const row of live.slice(1)){
  const id=String(row[idCol]);if(!wanted.has(id))continue;
  const before=rows.get(id);
  if(!before)added++;else if(hash(before)!==hash(row))updated++;else{unchanged++;continue;}
  rows.set(id,row);
 }
 return {grid:[header,...rows.values()],added,updated,unchanged};
}
export function rawRows(grid){
 checkGrid(grid);
 return [['ID chấm công','Bản ghi JSON','SHA-256'],['__headers__',JSON.stringify(grid[0]),hash(grid[0])],...grid.slice(1).map(row=>[String(row[grid[0].indexOf('id')]),JSON.stringify(row),hash(row)])];
}
export function parseRaw(rows){
 if(rows?.[1]?.[0]!=='__headers__')throw Error('Tab dữ liệu gốc không đúng định dạng.');
 const grid=rows.slice(1).filter(row=>row[0]).map(row=>{
  const parsed=JSON.parse(row[1]);if(hash(parsed)!==row[2])throw Error('Dữ liệu gốc đã thay đổi, cần đối chiếu trước khi tiếp tục.');
  return parsed;
 });
 checkGrid(grid);for(let i=2;i<rows.length;i++)if(rows[i]?.[0]&&String(grid[i-1][grid[0].indexOf('id')])!==String(rows[i][0]))throw Error('ID dữ liệu gốc không khớp.');
 return grid;
}
export function reportRows(grid,employees){
 checkGrid(grid);const people=new Map((employees||[]).slice(1).map(row=>{const p=object(employees[0],row);return [String(p.telegram_id),p];}));
 const time=value=>{if(!value)return '';const d=new Date(value);return Number.isFinite(+d)?new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(d):'Giờ không hợp lệ';};
 return [REPORT_HEADERS,...grid.slice(1).map(row=>object(grid[0],row)).sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(b.check_in).localeCompare(String(a.check_in))).map(r=>{
  const p=people.get(String(r.telegram_id)),notes=[];let pins=[],invalid=false;
  for(const k of ['in_context','out_context'])try{pins.push(point(r[k]));}catch{pins.push(null);invalid=true;notes.push('Thông tin duyệt cần kiểm tra');}
  if(!p)notes.push('Chưa tìm thấy nhân viên tương ứng trong danh sách hiện tại');
  const statuses=pins.filter(Boolean).map(p=>p.status);
  const status=invalid?'Cần kiểm tra':statuses.some(s=>s!=='approved')?'Chờ xác nhận / bổ sung':!r.check_out?'Chưa xuống ca':'Đã xác nhận';
  const places=[...new Set(pins.filter(Boolean).map(p=>[p.project,p.place].filter(Boolean).join(' · ')).filter(Boolean))];
  for(const p of pins.filter(Boolean))if(p.reason)notes.push(p.reason);
  const day=String(r.date).replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$3/$2/$1');
  return [day,p?.employee_code||p?.employee_id||'',p?.name||'Chưa đối chiếu tên',p?.department||'',time(r.check_in),time(r.check_out),r.late_minutes??'',r.check_out?(r.work_minutes??''):'',places.join(' / '),status,notes.join(' · '),String(r.id),String(r.telegram_id)];
 })];
}
export function mergeGrid(live,archived){
 checkGrid(live);if(!archived)return structuredClone(live);checkGrid(archived);
 if(hash(live[0])!==hash(archived[0]))throw Error('Cấu trúc công đã thay đổi. Cần chuyển đổi dữ liệu lưu trữ trước.');
 const id=live[0].indexOf('id'),map=new Map(archived.slice(1).map(r=>[String(r[id]),r]));
 for(const row of live.slice(1))map.set(String(row[id]),row);
 return [live[0],...map.values()];
}
export function archiveManifest(grid,ids){
 const idCol=grid[0].indexOf('id'),wanted=new Set(ids),rows=grid.slice(1).filter(r=>wanted.has(String(r[idCol]))).sort((a,b)=>String(a[idCol]).localeCompare(String(b[idCol])));
 if(rows.length!==wanted.size)throw Error('Thiếu bản ghi lưu trữ.');
 return {ids:[...wanted].sort(),digest:hash([grid[0],...rows])};
}
export function archiveSummary(grid){
 const out={};for(const row of grid.slice(1)){const r=object(grid[0],row),month=String(r.date).slice(0,7),id=String(r.telegram_id);out[month]??={};out[month][id]??={days:0,minutes:0};out[month][id].days++;out[month][id].minutes+=Number(r.work_minutes)||0;}return out;
}
export function selectArchive(grid,meta){
 const m=archiveManifest(grid,meta.ids);if(m.digest!==meta.digest)throw Error('Bản lưu trữ không khớp Supabase. Không tải dữ liệu thiếu hoặc đã bị sửa.');
 const ids=new Set(meta.ids),id=grid[0].indexOf('id');return [grid[0],...grid.slice(1).filter(r=>ids.has(String(r[id])))];
}
/**
 * @param {any} data @param {any} raw @param {string} [before]
 * @param {{from:string,to:string}|null} [range] only rows of this date range may leave Supabase
 */
export function preparePrune(data,raw,before=vnDay(),range=null){
 const live=data.books.main.Attendance;checkGrid(live);checkGrid(raw);
 const previous=data.attendanceArchive;
 if(previous)selectArchive(raw,previous);
 const dateCol=live[0].indexOf('date'),eligible=archiveCandidates(live,before).filter(r=>inRange(r[dateCol],range)),ids=eligible.map(r=>String(r[live[0].indexOf('id')]));
 const rawMap=new Map(raw.slice(1).map(r=>[String(r[raw[0].indexOf('id')]),r]));
 if(hash(live[0])!==hash(raw[0])||eligible.some(r=>hash(rawMap.get(String(r[live[0].indexOf('id')])))!==hash(r)))throw Error('Dữ liệu công thay đổi sau khi sao chép. Chạy đồng bộ lại trước khi dọn.');
 const manifest=archiveManifest(raw,[...(previous?.ids||[]),...ids]);
 const next=structuredClone(data),gone=new Set(ids);
 next.books.main.Attendance=[live[0],...live.slice(1).filter(r=>!gone.has(String(r[live[0].indexOf('id')])))];
 // Derived HR view is rebuilt from live + archive; never leave stale bulk copies in the hot state.
 if(next.books.main['Chấm công HR'])next.books.main['Chấm công HR']=next.books.main['Chấm công HR'].slice(0,1);
 const archived=selectArchive(raw,manifest);
 next.attendanceArchive={schema:1,sheetId:ATTENDANCE_SHEET_ID,rawSheet:RAW_SHEET,...manifest,summary:archiveSummary(archived),before,...(range?{range:{from:range.from,to:range.to}}:{}),archivedAt:new Date().toISOString()};
 return {next,ids,moved:ids.length,retained:next.books.main.Attendance.length-1,archived:manifest.ids.length};
}
let archiveCache;
async function sheetsClient(write=false,env=process.env){
 const {JWT}=await import('google-auth-library');
 if(!env.GOOGLE_SERVICE_ACCOUNT_EMAIL||!env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY)throw Error('Chưa cấu hình tài khoản Google Sheets trên Vercel.');
 const auth=new JWT({email:env.GOOGLE_SERVICE_ACCOUNT_EMAIL,key:env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY.replace(/\\n/g,'\n'),scopes:['https://www.googleapis.com/auth/spreadsheets'+(write?'':'.readonly')]});
 const token=await auth.getAccessToken();return async(path,body)=>{
  const res=await fetch('https://sheets.googleapis.com/v4/spreadsheets/'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token.token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',signal:AbortSignal.timeout(20000)});
  if(!res.ok)throw Error('Không truy cập được Sheet chấm công ('+res.status+'). Kiểm tra Sheets API và quyền service account.');return res.json();
 };
}
/**
 * Reads the file's name and tabs, and returns the real properties of the wanted tabs.
 * Missing or ambiguous tabs stop the run; the server log lists every tab the API returned.
 */
export async function resolveTabs(request,wanted,sheetId=ATTENDANCE_SHEET_ID){
 const meta=await request(sheetId+'?fields='+encodeURIComponent('properties(title),sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)))'));
 const result=matchTabs(meta,wanted,sheetId);
 if(result.missing.length||result.duplicates.length){
  console.error('attendance_sheet_tabs_mismatch',{sheetId,fileName:result.fileName,tabs:result.titles,missing:result.missing,duplicates:result.duplicates,
   tabsDetail:result.titles.map(t=>({title:t,length:t.length,nfc:t===t.normalize('NFC'),trimmed:t===t.trim()}))});
  throw Error(missingTabsMessage(result));
 }
 return result.found;
}
export async function readRawAttendance(sheetId=ATTENDANCE_SHEET_ID){
 const request=await sheetsClient(),tabs=await resolveTabs(request,[RAW_SHEET],sheetId);
 return parseRaw(await rawValues(request,tabs[RAW_SHEET].title,sheetId));
}
export async function loadAttendanceArchive(data){
 const meta=data.attendanceArchive;if(!meta?.ids?.length)return null;
 if(meta.sheetId!==ATTENDANCE_SHEET_ID||meta.rawSheet!==RAW_SHEET)throw Error('Cấu hình kho công không hợp lệ.');
 const key=meta.digest+':'+meta.sheetId;
 if(archiveCache?.key===key&&archiveCache.expires>Date.now())return structuredClone(archiveCache.grid);
 const grid=selectArchive(await readRawAttendance(meta.sheetId),meta);archiveCache={key,grid,expires:Date.now()+60000};return structuredClone(grid);
}
export function overlayAttendance(data,archive){
 if(!archive)return {input:data,strip:x=>x};
 const input=structuredClone(data),live=data.books.main.Attendance,archivedIds=new Set(data.attendanceArchive.ids);
 input.books.main.Attendance=mergeGrid(live,archive);
 return {input,strip(output){
  const final=output.books.main.Attendance,id=final[0].indexOf('id');
  const rows=final.slice(1).filter(r=>archivedIds.has(String(r[id])));
  if(archiveManifest([final[0],...rows],data.attendanceArchive.ids).digest!==data.attendanceArchive.digest)throw Error('Công đã lưu trữ chỉ được xem. Cần khôi phục trước khi sửa.');
  output.books.main.Attendance=[final[0],...final.slice(1).filter(r=>!archivedIds.has(String(r[id])))];
  if(output.books.main['Chấm công HR'])output.books.main['Chấm công HR']=output.books.main['Chấm công HR'].slice(0,1);
  return output;
 }};
}
async function rawValues(request,title,sheetId=ATTENDANCE_SHEET_ID){
 // The real tab title from the API (it may differ from RAW_SHEET in spaces, case or Unicode form).
 const range=encodeURIComponent("'"+String(title).replaceAll("'","''")+"'!A1:C50002"),result=await request(sheetId+'/values/'+range+'?valueRenderOption=UNFORMATTED_VALUE');
 if((result.values||[]).length>=50002)throw Error('Kho công vượt giới hạn đọc; cần mở rộng trước khi tiếp tục.');return result.values||[];
}
/** Raw tab → grid; null when the tab is still empty (first sync). Anything else unreadable stops the run. */
export function parseRawOrEmpty(values){
 const filled=(values||[]).filter(r=>(r||[]).some(v=>String(v??'').trim()));
 if(!filled.length||filled.length===1&&String(values[0]?.[0])==='ID chấm công')return null;
 return parseRaw(values);
}
export async function readRawSheet({request}={}){request=request||await sheetsClient();const tabs=await resolveTabs(request,[RAW_SHEET]);return parseRawOrEmpty(await rawValues(request,tabs[RAW_SHEET].title));}
async function writeTab(request,sheet,values){
 if(sheet.gridProperties.rowCount<values.length||sheet.gridProperties.columnCount<values[0].length)await request(ATTENDANCE_SHEET_ID+':batchUpdate',{requests:[{updateSheetProperties:{properties:{sheetId:sheet.sheetId,gridProperties:{rowCount:Math.max(sheet.gridProperties.rowCount,values.length),columnCount:Math.max(sheet.gridProperties.columnCount,values[0].length)}},fields:'gridProperties.rowCount,gridProperties.columnCount'}}]});
 for(let i=0;i<values.length;i+=100){const chunk=values.slice(i,i+100);await request(ATTENDANCE_SHEET_ID+':batchUpdate',{requests:[{updateCells:{start:{sheetId:sheet.sheetId,rowIndex:i,columnIndex:0},rows:chunk.map(r=>({values:r.map(v=>({userEnteredValue:typeof v==='number'?{numberValue:v}:{stringValue:String(v??'')}}))})),fields:'userEnteredValue'}}]});}
}
/**
 * Copies the live rows of one date range to the Sheet (both tabs, same columns as before).
 * Upsert by attendance ID: re-running never duplicates rows. Rows outside the range and archived
 * history stay untouched. The raw tab is read back and compared before returning.
 */
export async function syncAttendanceRange(data,range,{request}={}){
 request=request||await sheetsClient(true);
 const tabs=await resolveTabs(request,[REPORT_SHEET,RAW_SHEET]),reportSheet=tabs[REPORT_SHEET],rawSheet=tabs[RAW_SHEET];
 const existing=parseRawOrEmpty(await rawValues(request,rawSheet.title));
 if(data.attendanceArchive?.ids?.length){if(!existing)throw Error('Sheet chưa có công đã lưu trữ trước đây. Dừng để tránh mất lịch sử.');selectArchive(existing,data.attendanceArchive);}
 const live=data.books.main.Attendance;checkGrid(live);
 const dateCol=live[0].indexOf('date'),idCol=live[0].indexOf('id'),ids=live.slice(1).filter(r=>inRange(r[dateCol],range)).map(r=>String(r[idCol]));
 const merged=upsertRaw(existing,live,ids),raw=rawRows(merged.grid);
 if(merged.grid.length>50000||raw.some(r=>String(r[1]).length>49000))throw Error('Dữ liệu vượt giới hạn Sheet; chưa xóa dữ liệu.');
 await writeTab(request,reportSheet,reportRows(merged.grid,data.books.main.Employees));
 await writeTab(request,rawSheet,raw);
 // Read back every original value before allowing any deletion.
 const verified=parseRaw(await rawValues(request,rawSheet.title));
 if(hash(verified)!==hash(merged.grid))throw Error('Đối chiếu bản gốc thất bại. Không dọn Supabase.');
 return {grid:verified,ids,synced:ids.length,added:merged.added,updated:merged.updated,unchanged:merged.unchanged,rows:verified.length-1};
}
