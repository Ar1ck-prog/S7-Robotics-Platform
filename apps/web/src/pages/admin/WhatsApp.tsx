import {useQuery} from '@tanstack/react-query';
import {api} from '@/lib/api';
import type {Student} from '@/lib/domain';

export interface Billing {
 id:string; studentName:string; studentPhone?:string|null; parentPhone:string;
 status:string; amount:number; paidAmount:number; subscription?:number|null; dueDay?:number|null; dueDate?:string|null;
}
export const todayKz = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Aqtau'}).format(new Date());
export function draft(r:Billing, period:string, today:string, plan?:NonNullable<Student['payments']>[number]) {
 const first='Здравствуйте! Это S7 Robotics. Ученик: '+r.studentName+'.';
 const month=new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(period));
 if(r.status==='paid') return first+' Оплата за '+month+' получена. Спасибо!';
 const amount=(r.amount || plan?.amount || r.subscription || 0)-r.paidAmount;
 if(amount<=0) return first+' Хотим уточнить оплату абонемента за '+month+'.';
 const price=(amount/100).toLocaleString('ru-RU').replace(/\s/g,' ')+' ₸';
 const text=first+'\n'+(r.paidAmount?'Остаток к оплате':'К оплате')+' за абонемент за '+month+' — '+price+'.';
 const day=plan?.day || r.dueDay;
 const end=new Date(Date.parse(period.slice(0,7)+'-01')+32*86400000);
 end.setUTCDate(0);
 const due=r.dueDate || (day && day>=1 && day<=31 ? period.slice(0,8)+String(Math.min(day,end.getUTCDate())).padStart(2,'0') : '');
 if(!due) return text+' Спасибо!';
 const n=(Date.parse(due)-Date.parse(today))/86400000;
 const x=Math.abs(n);
 const unit=x%100>=11 && x%100<=14?'дней':x%10===1?'день':[2,3,4].includes(x%10)?'дня':'дней';
 const when=n===0?'Сегодня последний день оплаты.':n>0?'До срока оплаты '+x+' '+unit+'.':'Срок оплаты прошёл '+x+' '+unit+' назад.';
 return text+'\nСрок оплаты — '+due.split('-').reverse().join('.')+'. '+when+' Спасибо!';
}
export function WhatsApp({student,row,period=todayKz().slice(0,8)+'01'}:{student?:Student;row?:Billing;period?:string}) {
 const q=useQuery({queryKey:['student-payments',period,'whatsapp'],queryFn:()=>api<Billing[]>('/student-payments',{query:{period}}),enabled:!row,staleTime:15000,refetchInterval:60000});
 const r=row || q.data?.find(v=>v.id===student?.id);
 const phone=student?.phone || r?.studentPhone || r?.parentPhone;
 if(!phone || phone.includes(',') || !/^\+7\d{10}$/.test(phone) || phone.startsWith('+7000000')) return null;
 const plans=student?.payments?.filter(p=>p.type==='monthly');
 const text=r && !q.isError ? draft(r,period,todayKz(),plans?.length===1?plans[0]:undefined) : 'Здравствуйте! Это S7 Robotics.';
 const url='https://wa.me/'+phone.slice(1)+'?text='+encodeURIComponent(text);
 return <a href={url} title={text} target="_blank" rel="noopener noreferrer" onClick={e=>e.stopPropagation()} className="block w-fit py-1 text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400">Написать в WhatsApp</a>;
}
