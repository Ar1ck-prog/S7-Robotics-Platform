import { useState } from 'react';
import { useQuery,useQueryClient } from '@tanstack/react-query';
import { CalendarDays,CheckCheck,Copy,Plus,Trash2,ChevronRight,ClipboardCheck } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog,DialogContent } from '@/components/ui/overlay';
import { Card,Badge,Skeleton } from '@/components/ui/surface';
import { Field,Input,NativeSelect,Textarea } from '@/components/ui/form';
import { ErrorState } from '@/components/ui/data';
import { useRealtimeEvent } from '@/lib/realtime';

type Entry={title:string;assigneeId:string;dueAt:string};
type Item=Entry & {id:string;status:string;assigneeName:string};
type EventPlan={id:string;title:string;startsAt:string;closedAt:string|null;recap:string;items:Item[]};
type Editor={kind:'new'|'copy'|'add';title:string;date:string;id?:string;items:Entry[]};
const local=(t:number)=>new Date(t+18000000).toISOString().slice(0,16);
const instant=(v:string)=>Date.parse(v+':00+05:00');
const fmt=(v:string)=>new Date(v).toLocaleString('ru-RU',{timeZone:'Asia/Aqtau',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
const shift=(v:string,delta:number)=>v?local(instant(v)+delta):'';
const blank=(date:string):Entry=>({title:'',assigneeId:'',dueAt:date});

export function Events({admin,people,open}:{admin:boolean;people:{id:string;fullName:string}[];open:(id:string)=>void}) {
 const qc=useQueryClient();
 const events=useQuery({queryKey:['task-events'],queryFn:()=>api<EventPlan[]>('/task-events'),refetchInterval:30000});
 const [id,select]=useState('');
 const [archive,showArchive]=useState(false);
 const [mine,setMine]=useState('');
 const [form,setForm]=useState<Editor>();
 const [summary,setSummary]=useState<EventPlan>();
 const [busy,setBusy]=useState(false);
 const refresh=()=>{for(const key of ['task-events','tasks','counters','task']) void qc.invalidateQueries({queryKey:[key]});};
 useRealtimeEvent('tasks.changed',()=>void qc.invalidateQueries({queryKey:['task-events']}));
 const list=(events.data||[]).filter(e=>!!e.closedAt===archive);
 const current=list.find(e=>e.id===id)||list[0];
 const done=current?.items.filter(t=>t.status==='done').length||0;
 const total=current?.items.length||0;
 const choose=(value:string)=>{select(value);setMine('')};
 function edit(kind:Editor['kind'],e?:EventPlan) {
   const date=e?local(Date.parse(e.startsAt)):local(Date.now()+86400000).slice(0,11)+'10:00';
   const initial=kind==='copy'?shift(date,7*86400000):date;
   setForm({kind,id:e?.id,title:e?.title||'',date:initial,items:kind==='copy'&&e?e.items.map(t=>({
     title:t.title,assigneeId:people.some(p=>p.id===t.assigneeId)?t.assigneeId:'',
     dueAt:t.dueAt?local(Date.parse(t.dueAt)+7*86400000):initial
   })):[blank(initial)]});
 }
 async function run(fn:()=>Promise<void>){
   if(busy)return;
   setBusy(true);
   try {await fn(); refresh()} catch(e){toast.error((e as Error).message)} finally {setBusy(false)}
 }
 function update(i:number,patch:Partial<Entry>){
   if(form)setForm({...form,items:form.items.map((t,n)=>i===n?{...t,...patch}:t)});
 }
 async function save(f:Editor) {
   const items=f.items.map(t=>({...t,title:t.title.trim(),dueAt:new Date(instant(t.dueAt)).toISOString()}));
   const path=f.kind==='add'?'/task-events/'+f.id+'/items':'/task-events';
   const body=f.kind==='add'?{items}:{title:f.title.trim(),startsAt:new Date(instant(f.date)).toISOString(),items};
   const result=await api<{id:string}>(path,{method:'POST',body});
   showArchive(false);choose(result.id);setForm(undefined);toast.success(f.kind==='add'?'Задачи добавлены':'Событие создано');
 }
 async function finish(e:EventPlan,closed:boolean){
   await api('/task-events/'+e.id,{method:'PATCH',body:{closed,recap:e.recap}});
   showArchive(closed);choose(e.id);setSummary(undefined);toast.success(closed?'Итоги сохранены':'Событие открыто');
 }
 if(events.isLoading)return <Skeleton className="h-48"/>;
 if(events.error)return <ErrorState error={events.error} onRetry={()=>events.refetch()}/>;
 return <>
  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
   <div className="flex gap-1 rounded-xl bg-surface-2 p-1">
    {[false,true].map(a=><button key={String(a)} onClick={()=>{showArchive(a);choose('')}} className={'rounded-lg px-3 py-2 text-sm font-semibold '+(archive===a?'bg-surface shadow-sm':'text-fg-muted')}>{a?'Завершённые':'Открытые'} · {events.data?.filter(e=>!!e.closedAt===a).length}</button>)}
   </div>
   {admin&&<Button onClick={()=>edit('new')}><Plus/> Новое событие</Button>}
  </div>
  {!current?<Card className="grid justify-items-center gap-3 px-5 py-14 text-center">
   <CalendarDays className="size-10 text-primary"/><h2 className="text-xl font-bold">{archive?'Нет завершённых событий':'Пока нет событий'}</h2>
   <p className="max-w-md text-sm text-fg-muted">{archive?'Здесь сохраняются итоги и чек-листы.':admin?'Укажите дату, составьте чек-лист и распределите задачи между сотрудниками.':'Здесь появятся события, в которых вам назначили задачи.'}</p>
  </Card>:<div className="grid items-start gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
   <div className="flex gap-2 overflow-x-auto pb-2 lg:grid">{list.map(e=>
    <button key={e.id} onClick={()=>choose(e.id)} className={'min-w-52 rounded-2xl border p-4 text-left '+(current.id===e.id?'border-primary bg-primary-soft':'border-line bg-surface')}>
     <div className="mb-2 text-xs font-semibold text-fg-muted">{fmt(e.startsAt)}</div>
     <div className="break-words font-bold">{e.title}</div>
     <div className="mt-3 flex items-center gap-2 text-sm"><CheckCheck className="size-4 text-primary"/>{e.items.filter(t=>t.status==='done').length} из {e.items.length}<ChevronRight className="ml-auto size-4"/></div>
    </button>)}</div>
   <Card className="min-w-0 overflow-hidden">
    <div className="bg-slate-950 p-5 text-white sm:p-6">
     <div className="flex items-center gap-2 text-sm font-semibold text-cyan-200"><CalendarDays className="size-4"/>{fmt(current.startsAt)} · Актау</div>
     <h2 className="my-3 break-words text-2xl font-bold">{current.title}</h2>
     <div className="flex items-center justify-between gap-3 text-sm"><span>{admin?'Выполнено':'Мои задачи'} · {done} из {total}</span><b>{total?Math.round(100*done/total):0}%</b></div>
     <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/20"><div className="h-full rounded-full bg-cyan-300" style={{width:(total?100*done/total:0)+'%'}}/></div>
    </div>
    <div className="p-4 sm:p-6">
     {current.recap&&<div className="mb-4 rounded-xl bg-surface-2 p-4"><b>Итоги</b><p className="mt-1 whitespace-pre-wrap break-words text-sm">{current.recap}</p></div>}
     <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">Чек-лист</h3>
      {admin&&<NativeSelect aria-label="Задачи сотрудника" className="w-auto max-w-full" value={mine} onChange={e=>setMine(e.target.value)}><option value="">Все исполнители</option>{Array.from(new Map(current.items.map(t=>[t.assigneeId,t.assigneeName])).entries()).map(([k,v])=><option key={k} value={k}>{v}</option>)}</NativeSelect>}
     </div>
     <div className="my-3 divide-y divide-line">{current.items.filter(t=>!mine||t.assigneeId===mine).map(t=>{
      const late=t.status!=='done'&&t.dueAt&&Date.parse(t.dueAt)<Date.now();
      return <div key={t.id} className="flex items-start gap-3 py-4">
       <input type="checkbox" aria-label={t.title} className="mt-1 size-5 shrink-0 cursor-pointer accent-cyan-600" checked={t.status==='done'} disabled={busy} onChange={()=>run(async()=>{await api('/tasks/'+t.id,{method:'PATCH',body:{status:t.status==='done'?'in_progress':'done'}})})}/>
       <button onClick={()=>open(t.id)} className="min-w-0 flex-1 text-left">
        <div className={'break-words font-semibold '+(t.status==='done'?'text-fg-muted line-through':'')}>{t.title}</div>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-fg-muted"><span>{t.assigneeName}</span><span className={late?'font-semibold text-danger':''}>{late?'Просрочено · ':''}{t.dueAt?fmt(t.dueAt):''}</span>{t.status==='in_progress'&&<Badge tone="warning">В работе</Badge>}</div>
       </button><ChevronRight className="mt-1 size-4 text-fg-subtle"/>
      </div>})}</div>
     {admin&&<div className="flex flex-wrap gap-2 border-t border-line pt-4">
      {!archive&&<Button onClick={()=>edit('add',current)}><Plus/> Задача</Button>}
      <Button variant="secondary" onClick={()=>edit('copy',current)}><Copy/> Повторить</Button>
      <Button variant="secondary" onClick={()=>setSummary(current)}><ClipboardCheck/>{archive?'Итоги':'Завершить'}</Button>
     </div>}
    </div>
   </Card>
  </div>}
  <Dialog open={!!form} onOpenChange={v=>{if(!v)setForm(undefined)}}>
   {form&&<DialogContent size="xl" title={form.kind==='add'?'Добавить задачи':form.kind==='copy'?'Повторить событие':'Новое событие'} description="Время Актау. При смене даты сроки сдвинутся вместе с событием."
    footer={<Button loading={busy} disabled={!form.title.trim()||!form.date||(!form.items.length&&form.kind==='add')||form.items.some(t=>!t.title.trim()||!t.assigneeId||!t.dueAt)} onClick={()=>run(()=>save(form))}>{form.kind==='add'?'Назначить задачи':'Создать событие'}</Button>}>
    <div className="grid gap-4">
     {form.kind!=='add'&&<div className="grid gap-3 sm:grid-cols-2">
      <Field label="Название события"><Input value={form.title} maxLength={160} placeholder="Например, турнир роботов" onChange={e=>setForm({...form,title:e.target.value})}/></Field>
      <Field label="Дата и время"><Input type="datetime-local" value={form.date} onChange={e=>{
       const date=e.target.value;const diff=date&&form.date?instant(date)-instant(form.date):0;
       setForm({...form,date,items:form.items.map(t=>({...t,dueAt:shift(t.dueAt,diff)}))});
      }}/></Field></div>}
     <h3 className="font-semibold">Чек-лист · {form.items.length}</h3>
     {form.items.map((t,i)=><div key={i} className="grid gap-3 rounded-xl border border-line bg-surface-2 p-3 sm:grid-cols-2">
      <div className="flex gap-2 sm:col-span-2"><Input aria-label={'Задача '+(i+1)} maxLength={200} value={t.title} placeholder="Что нужно сделать?" onChange={e=>update(i,{title:e.target.value})}/><button aria-label="Убрать пункт" onClick={()=>setForm({...form,items:form.items.filter((_,n)=>n!==i)})}><Trash2 className="size-4 text-fg-muted"/></button></div>
      <Field label="Исполнитель"><NativeSelect value={t.assigneeId} onChange={e=>update(i,{assigneeId:e.target.value})}><option value="">Выберите сотрудника</option>{people.map(p=><option key={p.id} value={p.id}>{p.fullName}</option>)}</NativeSelect></Field>
      <Field label="Дедлайн"><Input type="datetime-local" value={t.dueAt} onChange={e=>update(i,{dueAt:e.target.value})}/></Field>
     </div>)}
     <Button variant="secondary" disabled={form.items.length>=100} onClick={()=>setForm({...form,items:[...form.items,blank(form.date)]})}><Plus/> Добавить пункт</Button>
    </div>
   </DialogContent>}
  </Dialog>
  <Dialog open={!!summary} onOpenChange={v=>{if(!v)setSummary(undefined)}}>
   {summary&&<DialogContent title="Итоги события" description="Незакрытые задачи останутся у исполнителей. Итоги видны администраторам."
    footer={<>{summary.closedAt&&<Button variant="secondary" disabled={busy} onClick={()=>run(()=>finish(summary,false))}>Открыть снова</Button>}<Button loading={busy} onClick={()=>run(()=>finish(summary,true))}>{summary.closedAt?'Сохранить':'Завершить событие'}</Button></>}>
    <Field label={summary.title}><Textarea rows={6} maxLength={4000} placeholder="Что получилось? Что изменить в следующий раз?" value={summary.recap} onChange={e=>setSummary({...summary,recap:e.target.value})}/></Field>
   </DialogContent>}
  </Dialog>
 </>;
}
