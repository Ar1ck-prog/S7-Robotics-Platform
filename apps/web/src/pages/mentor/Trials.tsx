import { useQuery } from '@tanstack/react-query';
import { useEffect,useState } from 'react';
import { Link } from 'react-router';
import { CalendarCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { dayKz,timeKz } from '@/components/shared/TrialFields';

interface Trial {id:string;name:string;startsAt:string;lessonId:string|null;branchName:string|null;room:string|null;groupName:string|null}
export function useTrialDays(from?:string,to?:string){
  const user=useUser();
  const [today,setToday]=useState(()=>dayKz());
  useEffect(()=>{const t=setInterval(()=>setToday(dayKz()),30000);return ()=>clearInterval(t)},[]);
  const dates={from:from||today,to:to||dayKz(Date.parse(today)+86400000)};
  return useQuery({queryKey:['mentor-trials',user.id,dates],queryFn:()=>api<Trial[]>('/mentor/trials',{query:dates}),enabled:user.role==='MENTOR',refetchInterval:30000,refetchOnWindowFocus:true});
}
export function TrialList({rows,failed,retry}:{rows?:Trial[];failed:boolean;retry:()=>void}){
  if(failed)return <button className="mb-4 rounded-lg bg-warning-soft p-3 text-sm" onClick={retry}>Пробные уроки не загрузились · Повторить</button>;
  if(!rows?.length)return null;
  return <section className="mb-5 rounded-2xl border border-primary/30 bg-primary-soft p-4">
    <h2 className="mb-2 flex items-center gap-2 text-base font-bold"><CalendarCheck className="size-5 text-primary"/>Пробные ученики · {rows.length}</h2>
    {rows.map(t=>{
      const d=dayKz(Date.parse(t.startsAt));
      const label=d===dayKz()?'Сегодня':d===dayKz(Date.now()+86400000)?'Завтра':d.split('-').reverse().join('.');
      const item=<div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-primary/20 py-2">
        <b className="text-sm text-primary">{label} · {timeKz(t.startsAt)}</b>
        <div><div className="font-semibold">{t.name}</div><div className="text-xs text-fg-muted">{[t.groupName||'Пробный урок',t.branchName,t.room].filter(Boolean).join(' · ')}</div></div>
      </div>;
      return t.lessonId?<Link key={t.id} to={'/mentor/lesson/'+t.lessonId}>{item}</Link>:<div key={t.id}>{item}</div>
    })}
  </section>
}
export function Trials({from,to,lessonId}:{from:string;to:string;lessonId?:string}){
  const q=useTrialDays(from,to);
  return <TrialList rows={lessonId?q.data?.filter(t=>t.lessonId===lessonId):q.data} failed={q.isError} retry={q.refetch}/>;
}
