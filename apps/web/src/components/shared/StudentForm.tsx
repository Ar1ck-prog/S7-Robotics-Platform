import { useMutation, useQueryClient } from '@tanstack/react-query';
import { TrialFields, trialDefaults, ready, trialBody } from './TrialFields';
import { Plus, Trash2, UserPlus } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, Input, NativeSelect, Textarea } from '@/components/ui/form';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import { RELATION, type Relation, type Student } from '@/lib/domain';
import { useBranches, useGroups } from '@/lib/queries';
import { InviteLinksDialog, type InviteItem } from './InviteLinks';
import { tr } from '@/lib/i18n';

interface ParentDraft {
  fullName: string;
  phone: string;
  relation: Relation;
}

export function CreateStudentDialog({ open, onOpenChange, defaultGroupId }: { open: boolean; onOpenChange: (v: boolean) => void; defaultGroupId?: string }) {
  const qc = useQueryClient();
  const groups = useGroups();
  const branches = useBranches();
  const [fullName, setFullName] = React.useState('');
  const [birthDate, setBirthDate] = React.useState('');
  const [school, setSchool] = React.useState('');
  const [studentPhone,setStudentPhone]=React.useState('');
  const [notes, setNotes] = React.useState('');
  const [groupId, setGroupId] = React.useState(defaultGroupId ?? '');
  const [branchId, setBranchId] = React.useState('');
  const [status, setStatus] = React.useState<'active' | 'trial'>('active');
  const [trial,setTrial]=React.useState(()=>trialDefaults());
  const [parents, setParents] = React.useState<ParentDraft[]>([{ fullName: '', phone: '', relation: 'mother' }]);
  const [invites, setInvites] = React.useState<InviteItem[]>([]);
  const [error, setError] = React.useState<string | null>(null);

  const reset = () => {
    setFullName('');
    setBirthDate('');
    setSchool('');
    setNotes(''); setStudentPhone('');
    setGroupId(defaultGroupId ?? '');
    setBranchId('');
    setStatus('active');
    setTrial(trialDefaults());
    setParents([{ fullName: '', phone: '', relation: 'mother' }]);
    setError(null);
  };

  const create = useMutation({
    mutationFn: () =>
      api<{ student: Student; invites: { fullName: string; url: string; parentId: string }[] }>('/students', {
        method: 'POST',
        body: {
          fullName,
          birthDate: birthDate || undefined,
          school: school || undefined,
          phone: studentPhone.trim() || undefined,
          notes: notes || undefined,
          status,
          ...(status==='trial'?trialBody(trial):{}),
          groupId: groupId || undefined,
          branchId: branchId || undefined,
          parents: parents.filter((p) => p.fullName.trim() && p.phone.trim()),
        },
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['students'] });
      qc.invalidateQueries({ queryKey: ['groups'] });
      qc.invalidateQueries({ queryKey: ['group'] });
      toast.success(tr('{0} добавлен(а)', res.student.fullName));
      const phones = new Map(parents.map((p) => [p.fullName.trim(), p.phone]));
      setInvites(res.invites.map((i) => ({ ...i, phone: phones.get(i.fullName) })));
      reset();
      onOpenChange(false);
    },
    onError: (e) => setError((e as Error).message),
  });

  const setParent = (i: number, patch: Partial<ParentDraft>) => setParents((ps) => ps.map((p, idx) => (idx === i ? { ...p, ...patch } : p)));

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          size="lg"
          title={tr('Новый ученик')}
          description={tr('У ребёнка нет аккаунта — в кабинет входит родитель. Новому родителю придёт ссылка-приглашение.')}
          footer={
            <>
              <Button variant="secondary" onClick={() => onOpenChange(false)}>
                {tr('Отмена')}
              </Button>
              <Button loading={create.isPending} disabled={fullName.trim().length < 2 || (!groupId && !branchId) || (status==='trial'&&!ready(trial))} onClick={() => create.mutate()}>
                <UserPlus /> {tr('Добавить')}
              </Button>
            </>
          }
        >
          <div className="grid gap-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={tr('ФИО ребёнка')} htmlFor="s-name" required className="sm:col-span-2">
                <Input id="s-name" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder={tr('Алихан Жумабаев')} autoFocus />
              </Field>
              <Field label="Телефон ученика" className="sm:col-span-2">
                <Input inputMode="tel" placeholder="+7 701 123 45 67" value={studentPhone} onChange={e=>setStudentPhone(e.target.value)} />
              </Field>
              <Field label={tr('Дата рождения')} htmlFor="s-bd">
                <Input id="s-bd" type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} />
              </Field>
              <Field label={tr('Школа')} htmlFor="s-school">
                <Input id="s-school" value={school} onChange={(e) => setSchool(e.target.value)} placeholder={tr('НИШ, школа №12…')} />
              </Field>
              <Field label={tr('Группа')} htmlFor="s-group">
                <NativeSelect id="s-group" value={groupId} onChange={(e) => {setGroupId(e.target.value);setTrial({...trial,lesson:'',scheduled:!!e.target.value})}}>
                  <option value="">{tr('Без группы')}</option>
                  {groups.data?.items.map((g) => (
                    <option key={g.id} value={g.id} disabled={(g.studentsCount ?? 0) >= g.capacity}>
                      {g.name} ({g.studentsCount ?? 0}/{g.capacity})
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label={tr('Филиал')} htmlFor="s-branch" required={!groupId}>
                <NativeSelect id="s-branch" value={branchId} onChange={(e) => {setBranchId(e.target.value);setTrial({...trial,lesson:''})}} disabled={!!groupId}>
                  <option value="">{tr('Выберите филиал')}</option>
                  {branches.data?.filter((b) => b.isActive).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </NativeSelect>
              </Field>
              <Field label={tr('Статус')} htmlFor="s-status">
                <NativeSelect id="s-status" value={status} onChange={(e) => setStatus(e.target.value as 'active' | 'trial')}>
                  <option value="active">{tr('Учится')}</option>
                  <option value="trial">{tr('Пробный урок')}</option>
                </NativeSelect>
              </Field>
              {status==='trial'&&<TrialFields value={trial} onChange={setTrial} groupId={groupId} branchId={branchId}/>}
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <h4 className="text-sm font-bold">{tr('Родители')}</h4>
                {parents.length < 2 && (
                  <Button size="sm" variant="ghost" onClick={() => setParents((p) => [...p, { fullName: '', phone: '', relation: 'father' }])}>
                    <Plus /> {tr('Второй родитель')}
                  </Button>
                )}
              </div>
              <div className="grid gap-3">
                {parents.map((p, i) => (
                  <div key={i} className="grid gap-3 rounded-xl border border-line bg-surface-2/40 p-3 sm:grid-cols-[1.3fr_1fr_130px_auto]">
                    <Input
                      aria-label={tr('ФИО родителя')}
                      placeholder={tr('ФИО родителя')}
                      value={p.fullName}
                      onChange={(e) => setParent(i, { fullName: e.target.value })}
                    />
                    <Input
                      aria-label={tr('Телефон')}
                      placeholder="+7 701 123 45 67"
                      inputMode="tel"
                      value={p.phone}
                      onChange={(e) => setParent(i, { phone: e.target.value })}
                    />
                    <NativeSelect aria-label={tr('Кем приходится')} value={p.relation} onChange={(e) => setParent(i, { relation: e.target.value as Relation })}>
                      {Object.entries(RELATION).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </NativeSelect>
                    {parents.length > 1 ? (
                      <Button variant="ghost" size="icon" aria-label={tr('Убрать')} onClick={() => setParents((ps) => ps.filter((_, idx) => idx !== i))}>
                        <Trash2 />
                      </Button>
                    ) : (
                      <span className="hidden sm:block sm:w-10" />
                    )}
                  </div>
                ))}
              </div>
              <p className="mt-2 text-[13px] text-fg-subtle">
                {tr('Если родитель уже есть в системе (тот же телефон), ребёнок привяжется к нему автоматически.')}
              </p>
            </div>

            <Field label={tr('Заметки (видят администраторы и ментор)')} htmlFor="s-notes">
              <Textarea id="s-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={tr('Аллергия, особенности, договорённости…')} />
            </Field>
            {error && (
              <div role="alert" className="rounded-xl bg-danger-soft px-3.5 py-3 text-sm font-medium text-danger">
                {error}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <InviteLinksDialog items={invites} onClose={() => setInvites([])} title={tr('Отправьте приглашения родителям')} />
    </>
  );
}
