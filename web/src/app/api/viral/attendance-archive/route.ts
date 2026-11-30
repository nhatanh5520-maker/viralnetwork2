import {NextResponse} from 'next/server';
import {webMember,loadViral,sameOrigin,makeEvents,invalidateViralState} from '@/lib/viral';
import {adminActor} from '../../../../../server/viral/admin.mjs';
import {archiveCandidates,archiveCheck,vnDay,vnDate,parseRange,inRange,readRawSheet,syncAttendanceRange,preparePrune,ATTENDANCE_SHEET_ID} from '../../../../../server/viral/attendance-archive.mjs';
export const runtime='nodejs';
export const maxDuration=60;
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'no-store'}});
async function authorized(){
 const user=await webMember();if(!user)throw Error('Cần đăng nhập quản trị.');
 const state=await loadViral();const actor=adminActor(state.data,user,process.env.VIRAL_ADMIN_EMAILS||'');
 return {...state,actor};
}
/** Rows of the range that may leave Supabase now (same safety rules as before), computed on the server. */
function eligibleIn(data:any,range:any,before:string){const live=data.books.main.Attendance,date=live[0].indexOf('date');return archiveCandidates(live,before).filter((r:any)=>inRange(r[date],range)).length;}
const status=(data:any,version:number)=>({version,before:vnDay(),live:data.books.main.Attendance.length-1,archived:data.attendanceArchive?.ids?.length||0,sheetId:ATTENDANCE_SHEET_ID,serviceAccountEmail:process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL||''});

// GET ?from=YYYY-MM-DD&to=YYYY-MM-DD → "Kiểm tra" for that range. Read only.
export async function GET(req:Request){
 let data:any,version:number;
 try{({data,version}=await authorized());}catch(e){return reply({error:e instanceof Error?e.message:'Không đọc được trạng thái lưu trữ.'},403);}
 try{
  const url=new URL(req.url),from=url.searchParams.get('from'),to=url.searchParams.get('to');
  if(!from&&!to)return reply({ok:true,...status(data,version)});
  const range=parseRange(from,to),before=vnDay();
  let raw=null,sheetError='';
  try{raw=await readRawSheet();}catch(e){sheetError=e instanceof Error?e.message:'Không đọc được Sheet chấm công.';}
  return reply({ok:true,...status(data,version),check:archiveCheck(data,raw,range,before),sheetError});
 }catch(e){return reply({error:e instanceof Error?e.message:'Không kiểm tra được.'},400);}
}

// POST {action:'sync'|'archive', from, to, version?, expected?}
export async function POST(req:Request){
 try{
  sameOrigin(req);const raw=await req.text();if(raw.length>2000)return reply({error:'Yêu cầu quá lớn.'},413);
  const body=JSON.parse(raw);if(!['sync','archive'].includes(body.action))throw Error('Thao tác không hợp lệ.');
  const range=parseRange(body.from,body.to);
  const {svc,data,version,actor}=await authorized();
  if(process.env.VIRAL_MAINTENANCE==='true')throw Error('Đang bảo trì; tạm dừng chuyển dữ liệu.');
  const label=vnDate(range.from)+' – '+vnDate(range.to);
  if(body.action==='sync'){
   // Copy only (today included); nothing is removed from Supabase.
   const copied=await syncAttendanceRange(data,range);
   console.info('attendance_sheet_sync',{actor:actor.id,from:range.from,to:range.to,synced:copied.synced,added:copied.added,updated:copied.updated});
   return reply({ok:true,action:'sync',range,synced:copied.synced,added:copied.added,updated:copied.updated,unchanged:copied.unchanged,moved:0});
  }
  if(body.version!==version)return reply({error:'Dữ liệu đã đổi. Bấm Kiểm tra lại trước khi chuyển.'},409);
  const before=vnDay(),expected=eligibleIn(data,range,before);
  if(body.expected!==expected)return reply({error:'Số dòng đủ điều kiện đã thay đổi ('+expected+' dòng). Bấm Kiểm tra lại trước khi chuyển.'},409);
  if(!expected)return reply({ok:true,action:'archive',range,synced:0,moved:0});
  // 1) write the range to the Sheet, 2) read it back and compare (inside syncAttendanceRange),
  // 3) only then remove exactly the verified eligible rows of the range.
  const copied=await syncAttendanceRange(data,range);
  const result=preparePrune(data,copied.grid,before,range);
  if(!result.moved)return reply({ok:true,action:'archive',range,synced:copied.synced,moved:0,retained:result.retained,archived:result.archived});
  result.next.adminAudit??=[];
  result.next.adminAudit.push({id:crypto.randomUUID(),at:new Date().toISOString(),actor:actor.id,name:actor.name,action:'attendance-archive',target:ATTENDANCE_SHEET_ID,
   reason:'Chuyển công '+label+' khỏi Supabase: đồng bộ '+copied.synced+' dòng lên Sheet, chuyển '+result.moved+' dòng đã đối chiếu',
   range:{from:range.from,to:range.to},synced:copied.synced,moved:result.moved,changes:{Attendance:{removed:result.moved}}});
  const {data:saved,error}=await svc.rpc('viral_commit',{expected_version:version,new_data:result.next,events:makeEvents(result.next)});
  if(error)throw Error('Không dọn được Supabase. Dữ liệu đã sao chép lên Sheet; cần thử lại.');
  if(!saved)return reply({error:'Có người vừa cập nhật dữ liệu. Chưa xóa công; bấm Kiểm tra rồi chạy lại.'},409);
  invalidateViralState();
  return reply({ok:true,action:'archive',range,synced:copied.synced,moved:result.moved,retained:result.retained,archived:result.archived});
 }catch(e){return reply({error:e instanceof Error?e.message:'Chuyển dữ liệu chưa thành công.'},400);}
}
