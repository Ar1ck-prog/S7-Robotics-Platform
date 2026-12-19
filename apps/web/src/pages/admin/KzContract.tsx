import { useState } from 'react';
import { FileSignature } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { Field, Input, NativeSelect } from '@/components/ui/form';
import { api } from '@/lib/api';
import type { Student } from '@/lib/domain';
import type { Contract } from '@/lib/finance';

function defaults(s: Student, c?: Contract) {
  const fields = (s.notes || '').split(';').map(v => v.trim());
  const note = (label: string) => fields.find(v => v.toLowerCase().startsWith(label + ' '))?.slice(label.length).trim() || '';
  const parent = s.parents.find(p => p.parentId === c?.parentId) ||
    (c ? undefined : s.parents.find(p => p.isPrimary) || (s.parents.length === 1 ? s.parents[0] : undefined));
  const current = s.enrollments.filter(e => !e.endDate);
  const group = current.find(e => e.group.id === c?.groupId)?.group || (current.length === 1 ? current[0].group : undefined);
  const groupText = [c?.groupName || group?.name || note('группа'), group?.course?.name || (!group && !c?.groupName ? note('программа') : '')].filter(Boolean).join(' / ');
  const cost = note('стоимость').replace(/\s/g,'');
  let price = /^\d{1,8}$/.test(cost) ? cost : '';
  if (c) {
    const discount = c.discountKind === 'percent' ? Math.round(c.tariffPrice * (c.discountValue || 0) / 10000) * 100 : c.discountValue || 0;
    price = c.tariffType === 'monthly' ? String(Math.max(0, c.tariffPrice-discount)/100) : '';
  }
  const tel = [c?.parentPhone,parent?.parent?.phone,s.phone].find(v => v && !v.startsWith('+7000000') && /^[+\d ()-]{10,22}$/.test(v)) || '';
  const date = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Aqtau'}).format(c ? new Date(c.createdAt) : new Date());
  return {number:c?.number || '', date, student:s.fullName, group:groupText, price, exam:'', parent:c?.parentName || parent?.parent?.fullName || '', iin:'', address:'', phone:tel};
}

type Form = ReturnType<typeof defaults>;
const labels: Record<keyof Form,string> = {
  number:'Номер договора', date:'Дата договора', student:'ФИО ученика', group:'Группа / программа',
  price:'Стоимость в месяц, ₸', exam:'Аттестация, ₸', parent:'ФИО представителя', phone:'Телефон представителя',
  iin:'ИИН представителя', address:'Адрес представителя'
};
export function KzContract({student, contract}: {student?:Student; contract?:Contract}) {
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<{s:Student; options:Contract[]; id:string; f:Form}>();
  async function open() {
    setBusy(true);
    try {
      const s = student || await api<Student>('/students/'+contract!.studentId);
      const options = contract ? [contract] : (await api<Contract[]>('/contracts',{query:{studentId:s.id}}))
        .filter(c=>c.studentId === s.id && (c.status === 'draft' || c.status === 'active'));
      const c = options.length === 1 ? options[0] : undefined;
      setData({s,options,id:c?.id || '',f:defaults(s,c)});
    } catch(e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  }
  async function save(f:Form) {
    if (!f.student.trim()) return toast.error('Укажите ФИО ученика');
    if (f.iin && !/^\d{12}$/.test(f.iin)) return toast.error('ИИН должен содержать 12 цифр');
    if ([f.price,f.exam].some(v=>v && !/^\d{1,8}([.,]\d{1,2})?$/.test(v))) return toast.error('Проверьте суммы в тенге');
    if (f.phone && !/^[+\d ()-]+$/.test(f.phone)) return toast.error('Проверьте телефон');
    setBusy(true);
    try {
      const path = '/s7-contract-v1.js';
      const [renderer, res] = await Promise.all([import(/* @vite-ignore */ path), api<Response>('/contract-kz-form',{raw:true})]);
      const bytes = await renderer.render(await res.arrayBuffer(),{...f,price:f.price.replace(',','.'),exam:f.exam.replace(',','.')});
      const url = URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
      const a = document.createElement('a');
      a.href=url;
      a.download=['Шарт',f.number,f.student].filter(Boolean).join(' ').replace(/[/\\:*?"<>|]/g,'-')+'.pdf';
      a.click();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    } catch(e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  }
  return <>
    <Button variant="secondary" loading={busy && !data} onClick={open}><FileSignature /> Договор KZ</Button>
    <Dialog open={!!data} onOpenChange={v=>{if(!v) setData(undefined);}}>
      {data && <DialogContent title="Шарт · S7 Robotics" description="Проверьте данные и телефон представителя. Пустые поля можно заполнить от руки."
        footer={<Button loading={busy} onClick={()=>save(data.f)}>Скачать PDF</Button>}>
        <div className="grid gap-3 sm:grid-cols-2">
          {data.options.length>1 && <Field label="Договор" className="sm:col-span-2">
            <NativeSelect value={data.id} onChange={e=>{
              const id=e.target.value;
              setData({...data,id,f:defaults(data.s,data.options.find(c=>c.id===id))});
            }}>
              <option value="">По карточке ученика</option>
              {data.options.map(c=><option key={c.id} value={c.id}>{c.number} · {c.tariffName}</option>)}
            </NativeSelect>
          </Field>}
          {(Object.keys(labels) as (keyof Form)[]).map(k=><Field key={k} label={labels[k]}>
            <Input value={data.f[k]} type={k==='date'?'date':'text'} autoComplete="off"
              inputMode={k==='iin'?'numeric':k==='price'||k==='exam'?'decimal':k==='phone'?'tel':'text'}
              onChange={e=>setData({...data,f:{...data.f,[k]:e.target.value}})} />
          </Field>)}
          <p className="text-xs text-fg-muted sm:col-span-2">В бланке указаны 8 занятий по 90 минут и оплата до 10-го числа. Изменения действуют только для этого PDF. Скачивание не создаёт начислений.</p>
        </div>
      </DialogContent>}
    </Dialog>
  </>;
}
