import { useState } from 'react';
import { Award } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { Field, Input } from '@/components/ui/form';
import type { Student } from '@/lib/domain';

function initial(s: Student) {
  const groups = s.enrollments.filter(e=>!e.endDate);
  const group = groups.length === 1 ? groups[0].group : undefined;
  const read = (key:string) => (s.notes || '').split(';').map(v=>v.trim()).find(v=>v.toLowerCase().startsWith(key+' '))?.slice(key.length).trim();
  const level = read('программа');
  const course = group?.course?.name || (!groups.length && level ? 'Робототехника '+level : 'Робототехника');
  const name = group?.name || (!groups.length ? read('группа') : '');
  return {
    student:s.fullName,
    program:[course, name].filter(Boolean).join(' • '),
    reason:'бағдарламасына белсенді қатысқаны үшін',
    date:new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Aqtau'}).format(new Date()),
    mentor:group?.mentor?.fullName || ''
  };
}

export function Diploma({student}:{student:Student}) {
  const [open,setOpen]=useState(false);
  const [f,set]=useState(()=>initial(student));
  const [busy,setBusy]=useState(false);
  async function save() {
    setBusy(true);
    try {
      const path='/s7-diploma-v1.js';
      const renderer=await import(/* @vite-ignore */ path);
      const pdf=await renderer.diploma(f);
      const a=document.createElement('a');
      const url=URL.createObjectURL(new Blob([pdf],{type:'application/pdf'}));
      a.href=url;
      a.download='Диплом — '+f.student.trim().replace(/[/\\:*?"<>|]/g,'-')+'.pdf';
      a.click();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    } catch(e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  }
  return <>
    <Button variant="secondary" onClick={()=>{set(initial(student));setOpen(true)}}><Award/> Диплом</Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent title="Диплом · S7 Robotics" description="Өзгерістер тек осы PDF құжатына енгізіледі."
        footer={<Button loading={busy} disabled={!f.student.trim()||!f.program.trim()||!f.reason.trim()||!f.date} onClick={save}>PDF жүктеу</Button>}>
        <div className="grid gap-4">
          <Field label="Оқушының аты-жөні"><Input value={f.student} onChange={e=>set({...f,student:e.target.value})}/></Field>
          <Field label="Бағдарлама және топ"><Input value={f.program} onChange={e=>set({...f,program:e.target.value})}/></Field>
          <Field label="Марапаттау себебі"><Input value={f.reason} onChange={e=>set({...f,reason:e.target.value})}/></Field>
          <Field label="Берілген күні"><Input type="date" value={f.date} onChange={e=>set({...f,date:e.target.value})}/></Field>
          <Field label="Ментор" hint="Бос қалдырсаңыз, қол қоюға орын қалады."><Input value={f.mentor} onChange={e=>set({...f,mentor:e.target.value})}/></Field>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}
