import { LocalWatch } from './LocalWatch';
import QRCode from 'qrcode';
import * as React from 'react';
import { Camera, Copy, Plus, RefreshCw, ShieldCheck, WifiOff } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardBody } from '@/components/ui/surface';
import { Field, Input, NativeSelect } from '@/components/ui/form';
import { PageHeader } from '@/components/ui/data';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import { useBranches } from '@/lib/queries';
import { useBranchId } from '@/lib/branch';
import { tr } from '@/lib/i18n';

type CameraItem = { id: string; name: string; branchId: string; protocol: string; status: 'online'|'offline'|'unconfigured'; lastSeenAt: string|null };
export default function CamerasPage() {
  const branchId = useBranchId(); const branches = useBranches();
  const [items, setItems] = React.useState<CameraItem[]>([]); const [open, setOpen] = React.useState(false); const [pair, setPair] = React.useState<{data:string; expiresAt:string}|null>(null); const [form, setForm] = React.useState({name:'', branchId: branchId || '', rtspUrl:''});
  const load = React.useCallback(async()=>setItems(await api<CameraItem[]>('/cameras')),[]); React.useEffect(()=>{load().catch(()=>undefined)},[load]); React.useEffect(()=>{if(branchId) setForm(f=>({...f,branchId}))},[branchId]);
  const create = async()=>{ await api('/cameras',{method:'POST',body:{...form,protocol:'rtsp'}}); toast.success(tr('Камера добавлена')); setOpen(false); setForm(f=>({...f,name:'',rtspUrl:''})); load(); };
  const makePair = async()=>{ const b=form.branchId || branchId; if(!b) return toast.error(tr('Выберите филиал')); const r=await api<{token:string;expiresAt:string}>('/cameras/pairing-token',{method:'POST',body:{branchId:b}}); const data=await QRCode.toDataURL(`${location.origin}/camera-pair?token=${r.token}`,{margin:2,width:260}); setPair({data,expiresAt:r.expiresAt}); };
  const visible=branchId?items.filter(x=>x.branchId===branchId):items;
  return <><PageHeader title={tr('Камеры')} description={tr('IP-камеры филиалов и безопасное подключение через QR-код')} actions={<Button onClick={()=>setOpen(true)}><Plus/> {tr('Добавить камеру')}</Button>}/>
  <LocalWatch />
  <div className="grid gap-4 md:grid-cols-3">{visible.map(c=><Card key={c.id}><CardBody><div className="flex items-center justify-between"><div className="flex items-center gap-3"><div className="grid size-10 place-items-center rounded-xl bg-primary-soft"><Camera className="size-5 text-primary"/></div><div><div className="font-bold">{c.name}</div><div className="text-xs text-fg-subtle">{c.protocol.toUpperCase()} · {c.status==='online'?tr('Онлайн'):tr('Офлайн')}</div></div></div>{c.status==='online'?<ShieldCheck className="text-success"/>:<WifiOff className="text-fg-subtle"/>}</div></CardBody></Card>)}{!visible.length&&<Card className="md:col-span-3"><CardBody><div className="py-10 text-center text-fg-muted">{tr('Камеры ещё не подключены')}</div></CardBody></Card>}</div><Dialog open={open} onOpenChange={setOpen}><DialogContent title={tr('Подключить камеру')} description={tr('RTSP-адрес шифруется и не отображается пользователям.')} footer={<><Button variant="secondary" onClick={()=>setOpen(false)}>{tr('Отмена')}</Button><Button onClick={create} disabled={!form.name||!form.branchId||!form.rtspUrl}>{tr('Сохранить')}</Button></>}><div className="grid gap-4"><Field label={tr('Название')}><Input value={form.name} onChange={e=>setForm({...form,name:e.target.value})} placeholder={tr('Камера входа')}/></Field><Field label={tr('Филиал')}><NativeSelect value={form.branchId} onChange={e=>setForm({...form,branchId:e.target.value})}><option value="">{tr('Выберите филиал')}</option>{branches.data?.filter(b=>b.isActive).map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</NativeSelect></Field><Field label="RTSP URL"><Input type="password" value={form.rtspUrl} onChange={e=>setForm({...form,rtspUrl:e.target.value})} placeholder="rtsp://camera.local/stream"/></Field><Button variant="secondary" onClick={makePair}><RefreshCw/> {tr('Создать QR-код привязки')}</Button></div></DialogContent></Dialog><Dialog open={!!pair} onOpenChange={()=>setPair(null)}><DialogContent title={tr('QR-код привязки камеры')} description={tr('Код действует 10 минут и используется только один раз.')}><div className="grid justify-items-center gap-3"><img src={pair?.data} alt={tr('QR-код привязки')}/><div className="text-xs text-fg-subtle">{pair&&new Date(pair.expiresAt).toLocaleString()}</div><Button variant="secondary" onClick={()=>{navigator.clipboard.writeText(pair?.data||'');toast.success(tr('Скопировано'))}}><Copy/> {tr('Скопировать')}</Button></div></DialogContent></Dialog></>;
}
