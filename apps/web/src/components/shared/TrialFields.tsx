import { useLessons, useMentors } from '@/lib/queries';
import { Field, Input, NativeSelect } from '@/components/ui/form';
import type { Student } from '@/lib/domain';

export const dayKz=(ms=Date.now())=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Aqtau'}).format(ms);
export const timeKz=(iso:string)=>new Date(iso).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Aqtau'});
export function trialDefaults(s?:Student){
  return {day:s?.trialAt?dayKz(Date.parse(s.trialAt)):dayKz(Date.now()+86400000),
    time:s?.trialAt?timeKz(s.trialAt):'',mentor:s?.trialMentorId||'',lesson:s?.trialLessonId||'',scheduled:!!s?.trialLessonId};
}
type State=ReturnType<typeof trialDefaults>;
export const ready=(s:State)=>s.scheduled?!!s.lesson:!!(s.day&&s.time&&s.mentor);
export function trialBody(s:State){
  return s.scheduled?{trialLessonId:s.lesson,trialMentorId:null,trialAt:null}:
    {trialLessonId:null,trialMentorId:s.mentor,trialAt:s.day+'T'+s.time+':00+05:00'};
}

export function TrialFields({value:v,onChange:set,groupId,branchId}:{value:State;onChange:(s:State)=>void;groupId?:string;branchId?:string}){
  const mentors=useMentors();
  const lessons=useLessons({from:dayKz(),to:dayKz(Date.now()+60*86400000),groupId:groupId||undefined,branchId:!groupId&&branchId?branchId:undefined},v.scheduled);
  const options=(lessons.data||[]).filter(l=>l.status==='planned'&&l.mentorId&&Date.parse(l.startsAt)>Date.now());
  return <div className="grid gap-3 rounded-xl border border-line bg-surface-2 p-4 sm:col-span-2 sm:grid-cols-2">
    <Field label="Пробный урок · время Актау" className="sm:col-span-2">
      <NativeSelect value={v.scheduled?'lesson':'direct'} onChange={e=>set({...v,scheduled:e.target.value==='lesson'})}>
        <option value="direct">Указать ментора и время</option>
        <option value="lesson">Выбрать занятие из расписания</option>
      </NativeSelect>
    </Field>
    {v.scheduled?<Field label="Занятие" className="sm:col-span-2" hint="Занятия с ментором на ближайшие 60 дней">
      <NativeSelect value={v.lesson} onChange={e=>set({...v,lesson:e.target.value})}>
        <option value="">{lessons.isLoading?'Загрузка…':lessons.isError?'Ошибка загрузки расписания':options.length?'Выберите урок':'Нет занятий с ментором'}</option>
        {v.lesson&&!options.some(l=>l.id===v.lesson)&&<option value={v.lesson}>Ранее выбранный урок</option>}
        {options.map(l=><option key={l.id} value={l.id}>{l.date.split('-').reverse().join('.')} · {l.startTime} · {l.groupName} · {l.mentorName}</option>)}
      </NativeSelect>
    </Field>:<>
      <Field label="Ментор" className="sm:col-span-2"><NativeSelect value={v.mentor} onChange={e=>set({...v,mentor:e.target.value})}>
        <option value="">{mentors.isError?'Не удалось загрузить менторов':'Выберите ментора'}</option>
        {mentors.data?.items.filter(m=>m.status==='active').map(m=><option key={m.id} value={m.id}>{m.fullName}</option>)}
      </NativeSelect></Field>
      <Field label="Дата"><Input type="date" value={v.day} onChange={e=>set({...v,day:e.target.value})}/></Field>
      <Field label="Начало"><Input type="time" value={v.time} onChange={e=>set({...v,time:e.target.value})}/></Field>
    </>}
  </div>
}
