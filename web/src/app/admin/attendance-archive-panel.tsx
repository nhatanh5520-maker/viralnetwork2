'use client';
import {useMemo,useState} from 'react';
type Blocked={id:string;date:string;name:string;department:string;reason:string;code:string};
type Check={range:{from:string;to:string;days:number};before:string;total:number;eligible:number;sheetChecked:boolean;onSheet:number;outdated:number;missing:number;blocked:{today:number;no_out:number;approval:number;other:number};blockedRows:Blocked[];blockedRowsTruncated?:number;archivedInRange:number};
type Status={version:number;before:string;live:number;archived:number;serviceAccountEmail:string;check?:Check;sheetError?:string};
const SHEET_URL='https://docs.google.com/spreadsheets/d/1VNqrBFuLrte3zju7d0MzPoft0yzJwN8pHveJVh2t84w/edit';
const MAX_DAYS=92;
// Calendar days in Vietnam time, as YYYY-MM-DD.
const vnToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const iso=(y:number,m:number,d:number)=>new Date(Date.UTC(y,m-1,d)).toISOString().slice(0,10);
const show=(value:string)=>value.replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$3/$2/$1');
function parseShown(text:string){const m=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text.trim());if(!m)return '';const value=iso(+m[3],+m[2],+m[1]);return show(value)===m[1].padStart(2,'0')+'/'+m[2].padStart(2,'0')+'/'+m[3]?value:'';}
function preset(kind:'lastMonth'|'thisMonth'|'lastWeek'){
 const [y,m,d]=vnToday().split('-').map(Number);
 if(kind==='thisMonth')return {from:iso(y,m,1),to:iso(y,m+1,0)};
 if(kind==='lastMonth')return {from:iso(y,m-1,1),to:iso(y,m,0)};
 const weekday=(new Date(Date.UTC(y,m-1,d)).getUTCDay()+6)%7; // Monday = 0
 return {from:iso(y,m,d-weekday-7),to:iso(y,m,d-weekday-1)};
}
// Types dd/mm/yyyy as digits are entered.
const mask=(text:string)=>{const digits=text.replace(/\D/g,'').slice(0,8);return [digits.slice(0,2),digits.slice(2,4),digits.slice(4)].filter(Boolean).join('/');};
function validate(from:string,to:string){
 const a=parseShown(from),b=parseShown(to);
 if(!a)return {error:'Từ ngày chưa đúng dạng dd/mm/yyyy.'};if(!b)return {error:'Đến ngày chưa đúng dạng dd/mm/yyyy.'};
 if(a>b)return {error:'Từ ngày phải trước hoặc bằng Đến ngày.'};
 const days=(Date.parse(b)-Date.parse(a))/86400000+1;if(days>MAX_DAYS)return {error:`Khoảng ngày tối đa ${MAX_DAYS} ngày; hiện đang chọn ${days} ngày.`};
 return {from:a,to:b,days};
}
const number=(n:number)=>n.toLocaleString('vi-VN');

export default function AttendanceArchivePanel(){
 const initial=preset('lastMonth');
 const [from,F]=useState(show(initial.from)),[to,T]=useState(show(initial.to));
 const [status,S]=useState<Status|null>(null),[busy,B]=useState(false),[message,M]=useState(''),[error,E]=useState('');
 const range=useMemo(()=>validate(from,to),[from,to]);
 const key=range.from?range.from+'|'+range.to:'';
 // A check only counts for the exact range it was run on; changing the dates clears it.
 const check=status?.check&&key===status.check.range.from+'|'+status.check.range.to?status.check:null;
 const setRange=(a:string,b:string)=>{F(a);T(b);M('');E('');S(s=>s?{...s,check:undefined,sheetError:''}:s);};
 async function runCheck(quiet=false){
  if(!range.from){E(range.error||'');return;}
  B(true);if(!quiet){E('');M('');}
  try{const response=await fetch('/api/viral/attendance-archive?from='+range.from+'&to='+range.to,{cache:'no-store'}),data=await response.json();if(!response.ok)throw Error(data.error||'Chưa kiểm tra được.');S(data);}
  catch(e){E((e as Error).message);S(null);}finally{B(false);}
 }
 async function run(action:'sync'|'archive'){
  if(!range.from){E(range.error||'');return;}
  if(action==='archive'){
   if(!check)return;
   if(!window.confirm(`Chuyển ${number(check.eligible)} dòng công từ ${show(range.from)} đến ${show(range.to!)} khỏi Supabase. Dữ liệu vẫn xem được trên web và trong Sheet.`))return;
  }
  B(true);E('');M('');
  try{
   const response=await fetch('/api/viral/attendance-archive',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,from:range.from,to:range.to,version:status?.version,expected:check?.eligible})}),data=await response.json();
   if(!response.ok)throw Error(data.error||'Chưa thực hiện được.');
   M(action==='sync'?`Đã đồng bộ ${number(data.synced)} dòng công ${show(range.from)} – ${show(range.to!)} lên Sheet (thêm mới ${number(data.added)}, cập nhật ${number(data.updated)}, giữ nguyên ${number(data.unchanged)}). Không xóa gì khỏi Supabase.`
    :`Đã đồng bộ ${number(data.synced)} dòng lên Sheet, đối chiếu xong và chuyển ${number(data.moved)} dòng công ${show(range.from)} – ${show(range.to!)} khỏi Supabase.`);
   B(false);await runCheck(true);
  }catch(e){E((e as Error).message);}finally{B(false);}
 }
 const blockedTotal=check?check.blocked.today+check.blocked.no_out+check.blocked.approval+check.blocked.other:0;
 const box=(label:string,value:number,hint?:string)=><div className="card" key={label}><small>{label}</small><b>{number(value)}</b>{hint&&<small>{hint}</small>}</div>;
 return <div className="card archive-panel">
  <h2>Lưu trữ bảng công</h2>
  <p>Đồng bộ công sang Google Sheets theo khoảng ngày. Chỉ chuyển khỏi Supabase các ngày trước hôm nay đã có giờ ra và hoàn tất duyệt. Web vẫn đọc được lịch sử đã lưu trữ.</p>
  <p><a href={SHEET_URL} target="_blank" rel="noopener noreferrer">Mở Sheet chấm công ↗</a></p>
  <div className="toolbar archive-range">
   <label>Từ ngày<input inputMode="numeric" placeholder="dd/mm/yyyy" aria-label="Từ ngày (dd/mm/yyyy)" value={from} onChange={e=>setRange(mask(e.target.value),to)}/></label>
   <label>Đến ngày<input inputMode="numeric" placeholder="dd/mm/yyyy" aria-label="Đến ngày (dd/mm/yyyy)" value={to} onChange={e=>setRange(from,mask(e.target.value))}/></label>
   {([['lastMonth','Tháng trước'],['thisMonth','Tháng này'],['lastWeek','Tuần trước']] as const).map(([k,label])=>{const p=preset(k);const on=range.from===p.from&&range.to===p.to;return <button type="button" key={k} className={on?'':'secondary'} aria-pressed={on} disabled={busy} onClick={()=>setRange(show(p.from),show(p.to))}>{label}</button>;})}
  </div>
  {range.error?<p role="alert" className="err">{range.error}</p>:<p className="hint archive-hint">Khoảng {show(range.from!)} – {show(range.to!)} · {range.days} ngày · giờ Việt Nam. Tối đa {MAX_DAYS} ngày.</p>}
  <div className="toolbar">
   <button disabled={busy||!range.from} onClick={()=>runCheck()}>Kiểm tra</button>
   <button disabled={busy||!range.from} onClick={()=>run('sync')}>Đồng bộ lên Sheet</button>
   <button disabled={busy||!check||!check.eligible} title={!check?'Bấm Kiểm tra cho khoảng ngày này trước':undefined} onClick={()=>run('archive')}>Đồng bộ và chuyển công cũ khỏi Supabase</button>
  </div>
  {status&&<p>Đang lưu trong Supabase: {number(status.live)} · Đã lưu trữ: {number(status.archived)} · Hôm nay: {show(status.before)}</p>}
  {status?.serviceAccountEmail&&<p className="hint archive-hint">Chia sẻ Sheet quyền Editor cho: <strong>{status.serviceAccountEmail}</strong></p>}
  {check&&<>
   <h3>Kết quả kiểm tra {show(check.range.from)} – {show(check.range.to)}</h3>
   <div className="summary">
    {box('Dòng công trong khoảng',check.total,'đang lưu trong Supabase')}
    {check.sheetChecked?box('Đã có trên Sheet',check.onSheet,check.outdated?`${number(check.outdated)} dòng có nhưng cần cập nhật`:'khớp với Supabase'):box('Đã có trên Sheet',0,'chưa đọc được Sheet')}
    {box('Chưa có trên Sheet',check.sheetChecked?check.missing:check.total)}
    {box('Đủ điều kiện chuyển',check.eligible,'khỏi Supabase')}
   </div>
   {status?.sheetError&&<p role="alert" className="err">Chưa đọc được Sheet nên chưa đối chiếu số dòng đã có: {status.sheetError}</p>}
   <div className="summary">
    {box('Chưa đủ: hôm nay / tương lai',check.blocked.today)}
    {box('Chưa đủ: thiếu giờ ra',check.blocked.no_out)}
    {box('Chưa đủ: chưa duyệt xong',check.blocked.approval,'đi quay / chấm công cần xác nhận')}
    {box('Chưa đủ: lý do khác',check.blocked.other)}
   </div>
   {check.archivedInRange>0&&<p className="hint archive-hint">Ngoài ra có {number(check.archivedInRange)} dòng của khoảng này đã chuyển khỏi Supabase từ trước; vẫn xem được trên web và trong Sheet.</p>}
   {blockedTotal>0&&<details className="archive-blocked"><summary>Xem {number(blockedTotal)} dòng chưa đủ điều kiện (để nhắc nhân viên)</summary><div className="scroll"><table><thead><tr><th>Nhân viên</th><th>Bộ phận</th><th>Ngày</th><th>Lý do</th></tr></thead><tbody>{check.blockedRows.map(r=><tr key={r.id}><td>{r.name}</td><td>{r.department}</td><td>{show(r.date)}</td><td>{r.reason}</td></tr>)}</tbody></table></div>{check.blockedRowsTruncated&&<p className="hint archive-hint">Đang hiện 1.000 / {number(check.blockedRowsTruncated)} dòng; thu hẹp khoảng ngày để xem hết.</p>}</details>}
  </>}
  {busy&&<p>Đang đối chiếu dữ liệu…</p>}{message&&<p role="status" className="success">{message}</p>}{error&&<p role="alert" className="err">{error}</p>}
 </div>;
}
