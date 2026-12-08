import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

const DEFAULT_API = (import.meta.env.VITE_API_URL || 'https://oiqoylfqlmgubgxugvxb.supabase.co/functions/v1/android-store-api').replace(/\/$/, '');
type Tab = 'overview'|'apps'|'codes'|'sources'|'subscriptions'|'users'|'audit'|'terminal'|'monitor'|'security';
type AnyRow = Record<string, any>;

function App() {
  const [token,setToken] = useState(() => sessionStorage.getItem('android_store_token') || '');
  const [email,setEmail] = useState('');
  const [password,setPassword] = useState('');
  const [apiUrl,setApiUrl] = useState(() => localStorage.getItem('android_store_api_url') || DEFAULT_API);
  const [loginBusy,setLoginBusy] = useState(false);
  const [loginError,setLoginError] = useState('');
  const [tab,setTab] = useState<Tab>('overview');
  const [stats,setStats] = useState<AnyRow|null>(null);
  const [items,setItems] = useState<AnyRow[]>([]);
  const [plans,setPlans] = useState<AnyRow[]>([]);
  const [busy,setBusy] = useState(false);
  const [syncingSource,setSyncingSource] = useState('');
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [codes,setCodes] = useState<string[]>([]);
  const [planId,setPlanId] = useState('');
  const [codeCount,setCodeCount] = useState(10);
  const [batchLabel,setBatchLabel] = useState('');
  const [sourceName,setSourceName] = useState('');
  const [sourceUrl,setSourceUrl] = useState('');
  const [sourceType,setSourceType] = useState('json');
  const [appName,setAppName] = useState('');
  const [appSlug,setAppSlug] = useState('');
  const [developer,setDeveloper] = useState('');
  const [description,setDescription] = useState('');
  const [iconUrl,setIconUrl] = useState('');
  const [newAppId,setNewAppId] = useState('');
  const [versionName,setVersionName] = useState('1.0.0');
  const [versionCode,setVersionCode] = useState('1');
  const [apk,setApk] = useState<File|null>(null);
  const [search,setSearch] = useState('');
  const [terminal,setTerminal] = useState<AnyRow|null>(null);
  const [emergencyState,setEmergencyState] = useState<AnyRow|null>(null);
  const [terminalInput,setTerminalInput] = useState('');
  const [terminalHistory,setTerminalHistory] = useState<{level:string;text:string}[]>([]);
  const [terminalData,setTerminalData] = useState<AnyRow|null>(null);
  const [monitorData,setMonitorData] = useState<AnyRow|null>(null);
  const [emergencyReason,setEmergencyReason] = useState('');
  const [emergencyBusy,setEmergencyBusy] = useState(false);

  const call = useCallback(async (path:string, options:RequestInit={}) => {
    const headers = new Headers(options.headers || {});
    headers.set('Content-Type','application/json');
    if(token) headers.set('Authorization',`Bearer ${token}`);
    const response = await fetch(apiUrl.trim().replace(/\/+$/,'')+path,{...options,headers});
    const data = response.status === 204 ? null : await response.json().catch(()=>({error:'INVALID_RESPONSE'}));
    if(!response.ok) throw new Error(data?.error || `HTTP_${response.status}`);
    return data;
  },[token,apiUrl]);

  const load = useCallback(async () => {
    if(!token) return;
    setBusy(true); setError('');
    try {
      if(tab==='terminal' || tab==='security') { const d=await call('/api/admin/terminal'); setTerminalData(d); setTerminal(d); setEmergencyState(d.emergency); setItems(tab==='security'?(d.securityEvents||[]):(d.events||[])); }
      else if(tab==='monitor') { const d=await call('/api/admin/monitor'); setMonitorData(d); setItems(d.securityEvents||[]); }
      else if(tab==='overview') {
        const [s,p] = await Promise.all([call('/api/admin/stats'),call('/api/admin/plans')]);
        setStats(s); setPlans(p.items||[]); if(!planId && p.items?.[0]) setPlanId(p.items[0].id);
      } else {
        const routes:Record<Tab,string> = {overview:'',apps:'/api/admin/apps',codes:'/api/admin/codes',sources:'/api/admin/sources',subscriptions:'/api/admin/subscriptions',users:'/api/admin/users',audit:'/api/admin/audit',terminal:'/api/admin/terminal',monitor:'/api/admin/monitor',security:'/api/admin/terminal'};
        const data = await call(routes[tab]);
        setItems(data.items||[]);
        if(tab==='codes' && !plans.length) {
          const p=await call('/api/admin/plans'); setPlans(p.items||[]); if(p.items?.[0]) setPlanId(p.items[0].id);
        }
      }
    } catch(e:any) {
      setError(e.message==='UNAUTHORIZED'?'انتهت الجلسة، سجّل الدخول من جديد.':e.message);
      if(e.message==='UNAUTHORIZED') logout();
    } finally { setBusy(false); }
  },[token,tab,call,planId,plans.length]);

  useEffect(()=>{ if(token) load(); },[token,tab]);
  useEffect(()=>{ if(!token || (tab!=='terminal' && tab!=='monitor')) return; const timer=window.setInterval(()=>{ load(); },5000); return ()=>window.clearInterval(timer); },[token,tab,load]);

  function logout(){sessionStorage.removeItem('android_store_token');setToken('');setStats(null);setItems([]);}
  async function login(e:React.FormEvent){
    e.preventDefault();setLoginBusy(true);setLoginError('');
    try{
      const root=apiUrl.trim().replace(/\/+$/,'');
      let parsed:URL;
      try { parsed=new URL(root); } catch { throw new Error('أدخل رابط API صحيحاً قبل تسجيل الدخول.'); }
      const apiPath=parsed.pathname.replace(/\/+$/,'');
      const isSupabaseFunction=apiPath==='/functions/v1/android-store-api';
      const isOriginRoot=apiPath==='' || apiPath==='/';
      if(parsed.protocol!=='https:' || !parsed.hostname || (!isSupabaseFunction && !isOriginRoot) || parsed.search || parsed.hash) throw new Error('أدخل رابط HTTPS الخاص بـ Android Store API كما هو، من دون /api أو /health.');
      const healthResponse=await fetch(root+'/health',{headers:{'Accept':'application/json'}});
      const health=await healthResponse.json().catch(()=>null);
      if(!healthResponse.ok || health?.ok!==true || health?.service!=='android-store-api') throw new Error('هذا الرابط لا يشير إلى Android Store API يعمل. افحص عنوان الخادم أولاً.');
      localStorage.setItem('android_store_api_url',root);
      const response=await fetch(root+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password})});
      const data=await response.json();
      if(!response.ok) throw new Error(data.error||'تعذر تسجيل الدخول');
      if(data.user?.role!=='admin') throw new Error('هذا الحساب ليس لديه صلاحية مدير.');
      sessionStorage.setItem('android_store_token',data.token);setToken(data.token);setPassword('');
    }catch(e:any){setLoginError(e.message)}finally{setLoginBusy(false)}
  }
  function runTerminalCommand(e:React.FormEvent){
    e.preventDefault();
    const command=terminalInput.trim().toLowerCase();
    if(!command)return;
    const add=(level:string,text:string)=>setTerminalHistory(old=>[...old,{level,text}].slice(-80));
    add('command','admin@android-store:~$ '+command);
    setTerminalInput('');
    if(command==='clear'){setTerminalHistory([]);return;}
    if(command==='help'||command==='?'){
      add('info','الأوامر المتاحة: help | status | services | security | logs | db ping');
      add('muted','وحدة طرفية للقراءة والمراقبة فقط؛ لا تنفذ أوامر نظام تشغيل أو أوامر عشوائية.');
    }else if(command==='status'){
      (terminal?.lines||[]).forEach((line:any)=>add(line.level,line.text));
    }else if(command==='services'){
      add('success','EDGE API: ONLINE');
      add(terminal?.database?.ok?'success':'error','POSTGRES DATABASE: '+(terminal?.database?.ok?'CONNECTED':'UNAVAILABLE'));
      add(terminal?.emergency?.emergency_mode?'critical':'success','STOREFRONT: '+(terminal?.emergency?.emergency_mode?'LOCKED':'AVAILABLE'));
      add('info','ADMIN CONSOLE: AVAILABLE');
    }else if(command==='security'){
      (terminal?.securityEvents||[]).slice(0,20).forEach((r:any)=>add(['critical','error','warning'].includes(r.severity)?r.severity:'info',new Date(r.created_at).toLocaleString('ar-IQ')+' | '+r.event_type+' | '+(r.email||'unknown')+' | '+(r.ip||'no-ip')));
    }else if(command==='logs'){
      const logs=[...(terminal?.events||[]).map((r:any)=>({at:r.created_at,level:r.level,text:r.source+' | '+r.message})),...(terminal?.securityEvents||[]).map((r:any)=>({at:r.created_at,level:r.severity||'info',text:r.event_type+' | '+(r.email||'unknown')+' | '+(r.ip||'no-ip')}))].sort((a:any,b:any)=>new Date(b.at).getTime()-new Date(a.at).getTime()).slice(0,30);
      logs.forEach((r:any)=>add(r.level,new Date(r.at).toLocaleString('ar-IQ')+' | '+r.text));
      if(!logs.length)add('muted','لا توجد سجلات بعد.');
    }else if(command==='db ping'){
      add(terminal?.database?.ok?'success':'error',terminal?.database?.ok?'Database replied successfully in '+terminal.database.latencyMs+'ms':'Database ping failed');
    }else{
      add('error','أمر غير معروف. اكتب help لعرض الأوامر المسموحة.');
    }
  }

  async function setEmergency(enabled:boolean){
    const reason=enabled?(emergencyReason.trim()||'تم التفعيل من لوحة تحكم المتجر'):'';
    if(enabled && !confirm('تأكيد تفعيل وضع الطوارئ؟ سيؤدي ذلك إلى إيقاف حركة العملاء والتنزيلات.')) return;
    if(!enabled && !confirm('تأكيد إيقاف وضع الطوارئ وإعادة الخدمة؟')) return;
    setEmergencyBusy(true);setError('');
    try{const d=await call('/api/admin/emergency',{method:'POST',body:JSON.stringify({enabled,reason})});setTerminalData((old)=>({...old,emergency:d.emergency}));setTerminal((old:any)=>({...old,emergency:d.emergency}));setEmergencyState(d.emergency);setNotice(enabled?'تم تفعيل وضع الطوارئ.':'تم إيقاف وضع الطوارئ.');await load();}
    catch(e:any){setError(e.message)}finally{setEmergencyBusy(false)}
  }
  async function generateCodes(e:React.FormEvent){
    e.preventDefault();setBusy(true);setError('');setCodes([]);
    try{const data=await call('/api/admin/codes/generate',{method:'POST',body:JSON.stringify({planId,count:Number(codeCount),label:batchLabel||undefined})});setCodes(data.codes||[]);setNotice(`تم إنشاء ${data.count} كود. انسخها الآن؛ لن يمكن عرضها مرة ثانية.`);await load();}
    catch(e:any){setError(e.message)}finally{setBusy(false)}
  }
  async function addSource(e:React.FormEvent){
    e.preventDefault();setBusy(true);setError('');
    try{await call('/api/admin/sources',{method:'POST',body:JSON.stringify({name:sourceName,url:sourceUrl,sourceType,enabled:false})});setSourceName('');setSourceUrl('');setNotice('تمت إضافة السورس. يبقى معطلاً إلى أن يتم فحص توافقه.');await load();}
    catch(e:any){setError(e.message)}finally{setBusy(false)}
  }
  async function addApp(e:React.FormEvent){
    e.preventDefault();setBusy(true);setError('');
    try{const a=await call('/api/admin/apps',{method:'POST',body:JSON.stringify({name:appName,slug:appSlug,developer,description,iconUrl:iconUrl||undefined,published:false,featured:false})});setNewAppId(a.id);setNotice('تم إنشاء صفحة التطبيق. أضف ملف APK وإصداره أدناه.');setAppName('');setAppSlug('');setDeveloper('');setDescription('');setIconUrl('');await load();}
    catch(e:any){setError(e.message)}finally{setBusy(false)}
  }
  async function uploadVersion(e:React.FormEvent){
    e.preventDefault();if(!newAppId||!apk)return;setBusy(true);setError('');
    try{
      if(apk.size>500*1024*1024) throw new Error('حجم APK أكبر من 500MB');
      const bytes=await apk.arrayBuffer();const digest=await crypto.subtle.digest('SHA-256',bytes);
      const sha256=Array.from(new Uint8Array(digest)).map(x=>x.toString(16).padStart(2,'0')).join('');
      const signed=await call('/api/admin/uploads/sign',{method:'POST',body:JSON.stringify({fileName:apk.name,contentType:'application/vnd.android.package-archive',sizeBytes:apk.size})});
      const uploaded=await fetch(signed.uploadUrl,{method:'PUT',headers:{'Content-Type':'application/vnd.android.package-archive'},body:apk});
      if(!uploaded.ok) throw new Error('فشل رفع الملف إلى التخزين الخاص. تحقق من إعداد CORS والتخزين.');
      await call(`/api/admin/apps/${newAppId}/versions`,{method:'POST',body:JSON.stringify({versionName,versionCode:Number(versionCode),fileKey:signed.key,fileSizeBytes:apk.size,sha256,published:true})});
      setNotice('تم رفع APK وإضافة الإصدار كمسودة. انشر التطبيق بعد مراجعته.');setApk(null);setNewAppId('');await load();
    }catch(e:any){setError(e.message)}finally{setBusy(false)}
  }
  async function syncSource(sourceId?:string){
    const targets=sourceId?items.filter((s:AnyRow)=>s.id===sourceId):items.filter((s:AnyRow)=>s.enabled);
    if(!targets.length){setError('لا توجد سورسات مفعّلة للمزامنة.');return;}
    setSyncingSource(sourceId||'all');setError('');setNotice('بدأت المزامنة سورساً بعد سورس لتجنب انتهاء مهلة الخادم…');
    const results:AnyRow[]=[];
    for(const source of targets){
      try{
        const data=await call(`/api/admin/sources/${source.id}/sync`,{method:'POST',body:'{}'});
        results.push(...(data.results||[]));
      }catch(e:any){results.push({sourceName:source.name,ok:false,imported:0,error:e.message||'SYNC_FAILED'});}
    }
    const imported=results.reduce((n: number,r:AnyRow)=>n+Number(r.imported||0),0);
    const failed=results.filter((r:AnyRow)=>!r.ok);
    setNotice(`انتهت المزامنة: أُضيف ${imported} تطبيق من ${results.length} سورس.`);
    if(failed.length)setError(failed.map((r:AnyRow)=>`${r.sourceName}: ${r.error}`).join(' • '));
    setSyncingSource('');await load();
  }
  async function toggleSource(source:AnyRow){
    try{await call(`/api/admin/sources/${source.id}`,{method:'PATCH',body:JSON.stringify({enabled:!source.enabled})});await load();}
    catch(e:any){setError(e.message)}
  }
  async function revoke(path:string,label:string){
    if(!confirm(`تأكيد ${label}؟`))return;
    try{await call(path,{method:'POST',body:'{}'});setNotice('تم تنفيذ العملية.');await load();}
    catch(e:any){setError(e.message)}
  }
  async function copyCodes(){await navigator.clipboard.writeText(codes.join('\n'));setNotice('تم نسخ الأكواد.');}
  const filtered=useMemo(()=>items.filter(x=>JSON.stringify(x).toLowerCase().includes(search.toLowerCase())),[items,search]);

  if(!token) return <div className="login-wrap"><div className="login-card"><div className="brand-mark">AS</div><span className="eyebrow">ANDROID STORE / CONTROL</span><h1>مرحباً بعودتك</h1><p>سجّل الدخول بحساب المدير للوصول إلى مركز إدارة المتجر.</p><form onSubmit={login}><label>رابط API الأساسي<input type="url" required value={apiUrl} onChange={e=>setApiUrl(e.target.value)} placeholder="https://your-api-domain.example"/></label><small>استخدم عنوان HTTPS الأساسي فقط، من دون /api أو /health.</small><label>البريد الإلكتروني<input type="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="admin@example.com"/></label><label>كلمة المرور<input type="password" required value={password} onChange={e=>setPassword(e.target.value)} placeholder="••••••••••••"/></label>{loginError&&<div className="alert error">{loginError}</div>}<button className="primary full" disabled={loginBusy}>{loginBusy?'جارٍ التحقق…':'تسجيل الدخول'}</button></form><small>الاتصال: {apiUrl || 'لم يتم ضبط API بعد'}</small></div></div>;

  const nav:[Tab,string,string][]=[['overview','◫','نظرة عامة'],['apps','▦','التطبيقات'],['codes','⌁','أكواد الاشتراك'],['sources','⇄','السورسات'],['subscriptions','♧','الاشتراكات'],['users','♙','المستخدمون'],['audit','◷','سجل العمليات'],['terminal','>_','Terminal / Console'],['monitor','◉','الفحص والمراقبة'],['security','⛨','الحماية والأمان']];
  return <div className="shell" dir="rtl">
    <aside className="sidebar"><div className="brand"><div className="brand-mark">AS</div><div><b>ANDROID STORE</b><small>ADMIN CONSOLE</small></div></div><div className="side-label">القائمة الرئيسية</div><nav>{nav.map(([id,icon,label])=><button key={id} className={tab===id?'nav-item active':'nav-item'} onClick={()=>{setTab(id);setSearch('');setNotice('')}}><span>{icon}</span>{label}</button>)}</nav><div className="side-bottom"><div className="secure"><span>●</span><div><b>جلسة إدارية</b><small>اتصال محمي</small></div></div><button className="logout" onClick={logout}>↪ تسجيل الخروج</button></div></aside>
    <main className="main"><header className="topbar"><div><span className="eyebrow">CONTROL CENTER / 2026</span><h1>{nav.find(n=>n[0]===tab)?.[2]}</h1><p>إدارة مركزية لتطبيقاتك واشتراكات المستخدمين.</p></div><div className="top-actions"><span className="admin-pill">● مدير</span><button className={emergencyState?.emergency_mode?"emergency-button is-active":"emergency-button"} onClick={()=>setEmergency(!Boolean(emergencyState?.emergency_mode))} disabled={emergencyBusy}>🚨 الطوارئ {emergencyState?.emergency_mode?"— مفعّلة":"— إيقاف الخدمات"}</button><button className="ghost" onClick={load}>↻ تحديث</button></div></header>
      {error&&<div className="alert error">{error}<button onClick={()=>setError('')}>×</button></div>}{notice&&<div className="alert success">{notice}<button onClick={()=>setNotice('')}>×</button></div>}
      {tab==='overview'&&<><section className="stats">{[['المستخدمون','users','♙'],['اشتراكات فعالة','active_subscriptions','✦'],['التطبيقات','applications','▦'],['التنزيلات','downloads','↓'],['أكواد متاحة','available_codes','⌁'],['السورسات النشطة','active_sources','⇄']].map(([label,key,icon])=><article className="stat" key={key}><span className="stat-icon">{icon}</span><small>{label}</small><strong>{stats?.[key]??'—'}</strong></article>)}</section><section className="panel"><div className="panel-head"><div><h2>إجراءات سريعة</h2><p>انتقل مباشرة إلى المهام الأكثر استخداماً.</p></div></div><div className="quick-actions"><button onClick={()=>setTab('apps')}>＋ إضافة تطبيق</button><button onClick={()=>setTab('codes')}>⌁ توليد أكواد</button><button onClick={()=>setTab('sources')}>⇄ إدارة السورسات</button><button onClick={()=>setTab('subscriptions')}>♧ مراجعة الاشتراكات</button></div></section><section className="panel"><div className="panel-head"><div><h2>خطط الاشتراك</h2><p>المدد المعرفة في قاعدة البيانات.</p></div></div><div className="plan-grid">{plans.map(p=><div className="plan" key={p.id}><b>{p.name}</b><strong>{p.duration_days} يوم</strong><small>{p.active?'متاحة':'متوقفة'}</small></div>)}</div></section></>}
      {tab==='codes'&&<><section className="panel"><div className="panel-head"><div><h2>مولّد أكواد الاشتراك</h2><p>تُنشأ الأكواد عشوائياً، وتُحفظ بصيغة Hash فقط. تظهر لك مرة واحدة.</p></div><span className="tag">SECURE GENERATOR</span></div><form className="form-grid" onSubmit={generateCodes}><label>خطة الاشتراك<select required value={planId} onChange={e=>setPlanId(e.target.value)}><option value="">اختر الخطة</option>{plans.map(p=><option key={p.id} value={p.id}>{p.name} — {p.duration_days} يوم</option>)}</select></label><label>عدد الأكواد<input type="number" min="1" max="500" value={codeCount} onChange={e=>setCodeCount(Number(e.target.value))}/></label><label className="wide">اسم المجموعة (اختياري)<input value={batchLabel} onChange={e=>setBatchLabel(e.target.value)} placeholder="مثلاً: دفعة ديسمبر"/></label><div className="wide"><button className="primary" disabled={busy||!planId}>＋ إنشاء الأكواد</button></div></form></section>{codes.length>0&&<section className="panel"><div className="panel-head"><div><h2>الأكواد الجديدة</h2><p>احتفظ بها الآن؛ لا يتم تخزين النص الأصلي.</p></div><button className="primary" onClick={copyCodes}>نسخ الكل</button></div><div className="code-list">{codes.map(c=><code key={c}>{c}</code>)}</div></section>}<TablePanel title="سجل الأكواد" rows={filtered} columns={['plan_name','status','redeemed_by','created_at','expires_at']} labels={['الخطة','الحالة','المستخدم','تاريخ الإنشاء','انتهاء الكود']} action={(r)=>revoke(`/api/admin/codes/${r.id}/revoke`,'إلغاء الكود')} actionLabel={(r)=>r.status==='available'?'إلغاء':'غير متاح'}/></>}
      {tab==='apps'&&<><section className="panel"><div className="panel-head"><div><h2>إضافة تطبيق جديد</h2><p>أنشئ بطاقة التطبيق أولاً ثم ارفع ملف APK الخاص به.</p></div></div><form className="form-grid" onSubmit={addApp}><label>اسم التطبيق<input required value={appName} onChange={e=>setAppName(e.target.value)}/></label><label>المعرّف (Slug)<input required value={appSlug} onChange={e=>setAppSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g,''))} placeholder="my-application"/></label><label>المطور<input required value={developer} onChange={e=>setDeveloper(e.target.value)}/></label><label>رابط الأيقونة<input type="url" value={iconUrl} onChange={e=>setIconUrl(e.target.value)}/></label><label className="wide">الوصف<textarea required minLength={10} value={description} onChange={e=>setDescription(e.target.value)}/></label><div className="wide"><button className="primary" disabled={busy}>إنشاء صفحة التطبيق</button></div></form></section>{newAppId&&<section className="panel"><div className="panel-head"><div><h2>رفع إصدار APK</h2><p>يُرفع الملف إلى التخزين الخاص عبر رابط مؤقت.</p></div></div><form className="form-grid" onSubmit={uploadVersion}><label>رقم الإصدار<input required value={versionName} onChange={e=>setVersionName(e.target.value)}/></label><label>Version Code<input type="number" min="1" required value={versionCode} onChange={e=>setVersionCode(e.target.value)}/></label><label className="wide">ملف APK<input type="file" accept=".apk,application/vnd.android.package-archive" required onChange={e=>setApk(e.target.files?.[0]||null)}/></label><div className="wide"><button className="primary" disabled={busy||!apk}>{busy?'جارٍ الرفع…':'رفع وإضافة الإصدار'}</button></div></form></section>}<TablePanel title="التطبيقات الحالية" rows={filtered} columns={['name','developer','category','featured','published','latest_version','updated_at']} labels={['التطبيق','المطور','التصنيف','مميز','منشور','آخر إصدار','آخر تحديث']} action={async (r)=>{await call(`/api/admin/apps/${r.id}`,{method:'PATCH',body:JSON.stringify({published:!r.published})});await load()}} actionLabel={(r)=>r.published?'إخفاء':'نشر'}/></>}
      {tab==='sources'&&<><section className="panel"><div className="panel-head"><div><h2>إضافة سورس</h2><p>يُحفظ السورس معطلاً افتراضياً حتى تتم مراجعة نوع البيانات والتوافق.</p></div></div><form className="form-grid" onSubmit={addSource}><label>اسم السورس<input required value={sourceName} onChange={e=>setSourceName(e.target.value)}/></label><label>نوع السورس<select value={sourceType} onChange={e=>setSourceType(e.target.value)}><option value="json">JSON API</option><option value="fdroid-index">F-Droid Index</option><option value="custom-api">Custom API</option></select></label><label className="wide">رابط HTTPS<input type="url" required value={sourceUrl} onChange={e=>setSourceUrl(e.target.value)} placeholder="https://example.com/catalog.json"/></label><div className="wide"><button className="primary" disabled={busy}>＋ إضافة السورس</button></div></form></section><section className="panel"><div className="panel-head"><div><h2>السورسات المسجلة</h2><p>اضغط مزامنة الآن لاستيراد بيانات التطبيقات. لن يتم تنزيل ملفات APK تلقائياً أو تجاوز مراجعة الإصدارات.</p></div><button className="primary" disabled={!!syncingSource} onClick={()=>syncSource()}>{syncingSource==='all'?'جارٍ مزامنة الجميع…':'مزامنة جميع السورسات'}</button></div><div className="table-wrap"><table><thead><tr><th>السورس</th><th>النوع</th><th>الرابط</th><th>الحالة</th><th>آخر مزامنة</th><th>إجراء</th></tr></thead><tbody>{filtered.map(s=><tr key={s.id}><td>{s.name}</td><td>{s.source_type}</td><td className="url-cell">{s.url}</td><td><span className={s.enabled?'status good':'status muted'}>{s.enabled?'مفعّل':'معطّل'}</span></td><td>{s.last_synced_at?new Date(s.last_synced_at).toLocaleString('ar-IQ'):'لم تتم'}</td><td><button className="small-btn" disabled={!s.enabled||!!syncingSource} onClick={()=>syncSource(s.id)}>{syncingSource===s.id?'جارٍ الاستيراد…':'مزامنة الآن'}</button> <button className="small-btn" onClick={()=>toggleSource(s)}>{s.enabled?'تعطيل':'تفعيل'}</button></td></tr>)}</tbody></table></div></section></>}
      {tab==='terminal'&&<><section className="terminal-status"><div><span className={terminal?.database?.ok?'dot online':'dot offline'}></span><b>API {terminal?.api?.ok?'ONLINE':'CHECKING'}</b></div><div><span className={terminal?.database?.ok?'dot online':'dot offline'}></span><b>DATABASE {terminal?.database?.ok?'CONNECTED':'OFFLINE'}</b></div><div><span className={terminal?.emergency?.emergency_mode?'dot offline':'dot online'}></span><b>{terminal?.emergency?.emergency_mode?'EMERGENCY LOCKDOWN':'NORMAL OPERATIONS'}</b></div><small>تحديث تلقائي كل 5 ثوانٍ • {terminal?.checkedAt?new Date(terminal.checkedAt).toLocaleTimeString('ar-IQ'):'بانتظار الاتصال'}</small></section><section className="terminal-panel"><div className="terminal-top"><div className="terminal-lights"><i></i><i></i><i></i></div><b>ANDROID STORE — SECURE TERMINAL</b><span>READ ONLY</span></div><div className="terminal-output"><div className="terminal-line info">Android Store Secure Operations Console [v1.0]</div><div className="terminal-line muted">اكتب help لعرض الأوامر المتاحة. هذه الشاشة تعرض سجلات حقيقية ولا تتيح تنفيذ أوامر نظام عشوائية.</div>{(terminal?.lines||[]).map((line:any,i:number)=><div className={'terminal-line '+line.level} key={'live-'+i}>[{new Date(terminal?.checkedAt||Date.now()).toLocaleTimeString('en-GB')}] {line.text}</div>)}{terminalHistory.map((line,i)=><div className={'terminal-line '+line.level} key={'cmd-'+i}>{line.text}</div>)}<form className="terminal-input-row" onSubmit={runTerminalCommand}><span>admin@android-store:~$</span><input aria-label="Terminal command" autoComplete="off" spellCheck={false} value={terminalInput} onChange={e=>setTerminalInput(e.target.value)} placeholder="help" /><button type="submit">تنفيذ</button></form></div></section><div className="terminal-grid"><section className="panel"><div className="panel-head"><div><h2>آخر أحداث النظام</h2><p>سجلات تشغيل فعلية من قاعدة البيانات</p></div></div><div className="event-feed">{(terminal?.events||[]).slice(0,15).map((r:any)=><div className="event-row" key={r.id}><span className={'event-level '+r.level}>{r.level}</span><div><b>{r.message}</b><small>{r.source} • {new Date(r.created_at).toLocaleString('ar-IQ')}</small></div></div>)}{!terminal?.events?.length&&<p className="empty">لا توجد أحداث نظام مسجلة حالياً.</p>}</div></section><section className="panel"><div className="panel-head"><div><h2>محاولات ونشاطات الأمان</h2><p>آخر تسجيلات الدخول والتنبيهات</p></div></div><div className="event-feed">{(terminal?.securityEvents||[]).slice(0,15).map((r:any)=><div className="event-row" key={r.id}><span className={'event-level '+(r.severity||'info')}>{r.severity||'info'}</span><div><b>{r.event_type}</b><small>{r.email||'حساب غير محدد'} • {r.ip||'IP غير متاح'} • {new Date(r.created_at).toLocaleString('ar-IQ')}</small></div></div>)}{!terminal?.securityEvents?.length&&<p className="empty">لا توجد أحداث أمنية مسجلة حالياً.</p>}</div></section></div></>}      {tab==='monitor'&&<><section className="stats">{[['قاعدة البيانات',monitorData?.database?.ok?'متصلة':'غير متصلة'],['زمن الاستجابة',(monitorData?.database?.latencyMs??'—')+' ms'],['المستخدمون',monitorData?.metrics?.users??'—'],['التطبيقات المنشورة',monitorData?.metrics?.published_apps??'—'],['تنزيلات 24 ساعة',monitorData?.metrics?.downloads_24h??'—'],['تنبيهات أمنية',monitorData?.metrics?.alerts_24h??'—']].map(([label,value])=><article className="stat" key={label}><small>{label}</small><strong>{String(value)}</strong></article>)}</section><section className="panel"><div className="panel-head"><div><h2>فحص صحة المتجر</h2><p>حالة API وقاعدة البيانات ومؤشرات الاستخدام.</p></div><button className="primary" onClick={load}>إعادة الفحص</button></div><span className={monitorData?.database?.ok?'status good':'status muted'}>{monitorData?.database?.ok?'قاعدة البيانات تعمل':'لم يتم تأكيد الاتصال'}</span><p>آخر فحص: {monitorData?.checkedAt?new Date(monitorData.checkedAt).toLocaleString('ar-IQ'):'لم يتم بعد'}</p></section><TablePanel title="الأحداث الأمنية الأخيرة" rows={items} columns={['event_type','severity','email','ip','created_at']} labels={['الحدث','الخطورة','الحساب','IP','الوقت']}/></>}
      {tab==='security'&&<><section className="panel"><div className="panel-head"><div><h2>مركز الحماية والأمان</h2><p>مراجعة محاولات الدخول والتنبيهات وسجل الإجراءات الإدارية.</p></div><button className="primary" onClick={load}>↻ تحديث الحماية</button></div><div className="stats"><article className="stat"><small>محاولات دخول فاشلة خلال 24 ساعة</small><strong>{terminalData?.metrics?.failed_logins_24h??'—'}</strong></article><article className="stat"><small>تنبيهات أمنية خلال 24 ساعة</small><strong>{terminalData?.metrics?.alerts_24h??'—'}</strong></article><article className="stat"><small>وضع الطوارئ</small><strong>{terminalData?.emergency?.emergency_mode?'مفعّل':'متوقف'}</strong></article></div></section><TablePanel title="سجل التنبيهات الأمنية" rows={items} columns={['event_type','severity','email','ip','details','created_at']} labels={['نوع الحدث','الخطورة','الحساب','IP','التفاصيل','الوقت']}/><TablePanel title="آخر الإجراءات الإدارية" rows={terminalData?.recentAdminActions||[]} columns={['actor_email','action','entity_type','result','created_at']} labels={['المدير','الإجراء','النوع','النتيجة','الوقت']}/></>}
      {tab==='subscriptions'&&<TablePanel title="المشتركون" rows={filtered} columns={['email','display_name','plan_name','status','starts_at','ends_at']} labels={['البريد','الاسم','الخطة','الحالة','بداية الاشتراك','الانتهاء']} action={(r)=>revoke(`/api/admin/subscriptions/${r.id}/revoke`,'إلغاء الاشتراك')} actionLabel={()=>'إلغاء'} secondaryAction={async (r)=>{await call(`/api/admin/subscriptions/${r.id}/extend`,{method:'POST',body:JSON.stringify({days:30})});await load()}} secondaryLabel={()=>'تمديد 30 يوم'}/>}
      {tab==='users'&&<TablePanel title="حسابات المستخدمين" rows={filtered} columns={['email','display_name','status','created_at']} labels={['البريد','الاسم','الحالة','تاريخ التسجيل']} action={async (r)=>{await call(`/api/admin/users/${r.id}/status`,{method:'PATCH',body:JSON.stringify({status:r.status==='active'?'suspended':'active'})});await load()}} actionLabel={(r)=>r.status==='active'?'إيقاف':'إعادة تفعيل'}/>}
      {tab==='audit'&&<TablePanel title="سجل العمليات الإدارية" rows={filtered} columns={['actor_email','action','entity_type','result','created_at']} labels={['المدير','العملية','نوع العنصر','النتيجة','الوقت']}/>}
      {busy&&<div className="loading">جارٍ تحميل البيانات…</div>}
      {tab!=='overview'&&<div className="toolbar"><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="بحث في النتائج…"/><span>{filtered.length} نتيجة</span></div>}
      <footer>ANDROID STORE <span>•</span> Admin Console <span>•</span> Protected workspace</footer>
    </main>
  </div>;
}

function TablePanel({title,rows,columns,labels,action,actionLabel,secondaryAction,secondaryLabel}:{title:string;rows:AnyRow[];columns:string[];labels:string[];action?:(r:AnyRow)=>void;actionLabel?:(r:AnyRow)=>string;secondaryAction?:(r:AnyRow)=>void;secondaryLabel?:(r:AnyRow)=>string}){
  const fmt=(v:any)=>{if(v===true)return 'نعم';if(v===false)return 'لا';if(!v)return '—';if(typeof v==='string'&&/^\d{4}-\d\d-\d\dT/.test(v))return new Date(v).toLocaleString('ar-IQ');return String(v)};
  return <section className="panel"><div className="panel-head"><div><h2>{title}</h2><p>البيانات الحقيقية المسترجعة من الخادم.</p></div></div><div className="table-wrap"><table><thead><tr>{labels.map(x=><th key={x}>{x}</th>)}{(action||secondaryAction)&&<th>إجراء</th>}</tr></thead><tbody>{rows.map((r,i)=><tr key={r.id||i}>{columns.map(c=><td key={c}>{c==='status'?<span className={['active','available','success'].includes(r[c])?'status good':'status muted'}>{fmt(r[c])}</span>:fmt(r[c])}</td>)}{(action||secondaryAction)&&<td>{action&&<button className="danger small-btn" onClick={()=>action(r)}>{actionLabel?.(r)||'إجراء'}</button>}{secondaryAction&&<button className="small-btn" onClick={()=>secondaryAction(r)}>{secondaryLabel?.(r)||'إجراء آخر'}</button>}</td>}</tr>)}{rows.length===0&&<tr><td colSpan={columns.length+((action||secondaryAction)?1:0)} className="empty">لا توجد بيانات لعرضها حالياً.</td></tr>}</tbody></table></div></section>
}
createRoot(document.getElementById('root')!).render(<App/>);
