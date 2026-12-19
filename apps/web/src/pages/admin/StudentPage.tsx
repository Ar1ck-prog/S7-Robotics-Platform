import { Diploma } from './Diploma';
import { TrialFields,trialDefaults,trialBody,ready,dayKz,timeKz } from '@/components/shared/TrialFields';
import { WhatsApp } from './WhatsApp';
import { KzContract } from './KzContract';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRightLeft,
  CalendarDays,
  KeyRound,
  LogOut,
  MessageSquareText,
  MoreHorizontal,
  Pencil,
  Phone,
  Plus,
  School,
  Trash2,
  Unlink,
  UserPlus,
} from 'lucide-react';
import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { InviteLinksDialog, type InviteItem } from '@/components/shared/InviteLinks';
import { StudentActivity } from '@/components/shared/StudentActivity';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, KeyValue, PageHeader, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/data';
import { Field, Input, NativeSelect, Textarea } from '@/components/ui/form';
import { ConfirmDialog, Dialog, DialogContent, Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/overlay';
import { Avatar, Badge, Card, CardBody, CardHeader, Skeleton } from '@/components/ui/surface';
import { api } from '@/lib/api';
import { RELATION, scheduleLabel, STUDENT_STATUS, type InviteLink, type Relation, type Student, type StudentStatus } from '@/lib/domain';
import { age, date, phone, yearsLabel } from '@/lib/format';
import { useBranches, useGroups } from '@/lib/queries';
import { STATUS_LABEL } from '@/lib/types';
import { tr } from '@/lib/i18n';

export default function StudentPage() {
  const { studentId = '' } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['student', studentId], queryFn: () => api<Student>(`/students/${studentId}`) });
  const [editing, setEditing] = React.useState(false);
  const [enrolling, setEnrolling] = React.useState(false);
  const [transfer, setTransfer] = React.useState<string | null>(null);
  const [addParent, setAddParent] = React.useState(false);
  const [invites, setInvites] = React.useState<InviteItem[]>([]);
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['student', studentId] });
    qc.invalidateQueries({ queryKey: ['students'] });
    qc.invalidateQueries({ queryKey: ['student-payments'] });
    qc.invalidateQueries({ queryKey: ['groups'] });
  };

  const unenroll = useMutation({
    mutationFn: (groupId: string) => api(`/groups/${groupId}/students/${studentId}/unenroll`, { method: 'POST', body: {} }),
    onSuccess: () => {
      invalidate();
      toast.success(tr('Ученик выведен из группы'));
    },
  });
  const link = useMutation({
    mutationFn: ({ parentId, reset }: { parentId: string; reset: boolean }) =>
      api<InviteLink>(`/users/${parentId}/${reset ? 'reset-password' : 'invite'}`, { method: 'POST' }),
  });
  const navigate = useNavigate();
  const [confirmRemove, setConfirmRemove] = React.useState(false);
  const [unlinkOf, setUnlinkOf] = React.useState<{ id: string; fullName: string } | null>(null);
  const remove = useMutation({
    mutationFn: () => api<{ contractsTerminated: number }>(`/students/${studentId}`, { method: 'DELETE' }),
    onSuccess: (r) => {
      invalidate();
      toast.success(r.contractsTerminated ? tr('Ученик удалён, договоров закрыто: {0}', r.contractsTerminated) : tr('Ученик удалён'));
      navigate('/admin/students');
    },
  });
  const unlink = useMutation({
    mutationFn: (parentId: string) => api(`/students/${studentId}/parents/${parentId}`, { method: 'DELETE' }),
    onSuccess: () => {
      invalidate();
      setUnlinkOf(null);
      toast.success(tr('Родитель отвязан'));
    },
  });

  if (q.isLoading)
    return (
      <div className="grid gap-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 rounded-2xl" />
      </div>
    );
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const s = q.data;
  const a = age(s.birthDate);

  return (
    <>
      <PageHeader
        back={
          <Link to="/admin/students" className="mb-2 inline-flex items-center gap-1 text-sm font-semibold text-fg-subtle hover:text-fg">
            <ArrowLeft className="size-4" /> {tr('Ученики')}
          </Link>
        }
        title={
          <span className="flex items-center gap-3">
            <Avatar name={s.fullName} size={48} className="hidden sm:inline-flex" />
            {s.fullName}
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={STUDENT_STATUS[s.status].tone} dot>
              {STUDENT_STATUS[s.status].label}
            </Badge>
            {a !== null && <span>{yearsLabel(a)}</span>}
            {s.status==='trial'&&s.trialAt&&<span>{dayKz(Date.parse(s.trialAt)).split('-').reverse().join('.')} · {timeKz(s.trialAt)}</span>}
            {s.school && (
              <span className="inline-flex items-center gap-1">
                <School className="size-3.5" /> {s.school}
              </span>
            )}
          </span>
        }
        actions={
          <>
            <KzContract student={s} />
            <Diploma student={s} />
              <Button variant="secondary" onClick={() => setEditing(true)}>
              <Pencil /> {tr('Изменить')}
            </Button>
            <Button onClick={() => setEnrolling(true)}>
              <Plus /> {tr('В группу')}
            </Button>
            <Menu>
              <MenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={tr('Ещё')}>
                  <MoreHorizontal />
                </Button>
              </MenuTrigger>
              <MenuContent>
                <MenuItem danger onSelect={() => setConfirmRemove(true)}>
                  <Trash2 /> {tr('Удалить ученика')}
                </MenuItem>
              </MenuContent>
            </Menu>
          </>
        }
      />

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">{tr('Обзор')}</TabsTrigger>
          <TabsTrigger value="activity">{tr('Посещаемость и фидбэк')}</TabsTrigger>
          <TabsTrigger value="history">{tr('История групп')}</TabsTrigger>
        </TabsList>
        <TabsContent value="overview">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-5">
              <Card>
                <CardHeader title={tr('Группы')} icon={<CalendarDays />} />
                <CardBody className="grid gap-3">
                  {s.enrollments.length ? (
                    s.enrollments.map((e) => (
                      <div
                        key={e.id}
                        className="flex flex-wrap items-center gap-3 rounded-xl border p-3.5"
                        style={{ borderColor: e.group.course.color, backgroundColor: e.group.course.color + '20' }}
                      >
                        <span className="h-10 w-1.5 rounded-full" style={{ background: e.group.course.color }} />
                        <div className="min-w-0 flex-1">
                          <Link to={`/admin/groups/${e.group.id}`} className="font-semibold hover:text-primary">
                            {e.group.name}
                          </Link>
                          <div className="text-[13px] text-fg-subtle">
                            {scheduleLabel(e.group.schedule)} {tr('· ментор')} {e.group.mentor?.fullName ?? '—'} {tr('· с')} {date(e.startDate, 'd MMM yyyy')}
                          </div>
                        </div>
                        <Menu>
                          <MenuTrigger asChild>
                            <Button variant="ghost" size="sm">
                              {tr('Действия')}
                            </Button>
                          </MenuTrigger>
                          <MenuContent>
                            <MenuItem onSelect={() => setTransfer(e.group.id)}>
                              <ArrowRightLeft /> {tr('Перевести в другую группу')}
                            </MenuItem>
                            <MenuItem danger onSelect={() => unenroll.mutate(e.group.id)}>
                              <LogOut /> {tr('Вывести из группы')}
                            </MenuItem>
                          </MenuContent>
                        </Menu>
                      </div>
                    ))
                  ) : (
                    <EmptyState compact title={tr('Не в группе')} description={tr('Добавьте ученика в группу, чтобы он появился в расписании ментора.')} />
                  )}
                </CardBody>
              </Card>
              {!s.phone && <Button variant="secondary" onClick={()=>setEditing(true)}><Phone /> Добавить телефон</Button>}
              {s.phone && (
                <Card>
                  <CardHeader title={tr('Телефон')} icon={<Phone />} />
                  <CardBody><a className="text-primary" href={`tel:${s.phone}`}>{phone(s.phone)}</a><WhatsApp student={s} /></CardBody>
                </Card>
              )}
              {s.notes && (
                <Card>
                  <CardHeader title={tr('Заметки')} icon={<MessageSquareText />} />
                  <CardBody className="whitespace-pre-wrap pt-3 text-sm text-fg-muted">{s.notes}</CardBody>
                </Card>
              )}
            </div>
            <Card className="content-start">
              <CardHeader
                title={tr('Родители')}
                action={
                  <Button size="sm" variant="ghost" onClick={() => setAddParent(true)}>
                    <UserPlus /> {tr('Добавить')}
                  </Button>
                }
              />
              <CardBody className="grid grid-cols-[minmax(0,1fr)] gap-3">
                {s.parents.map((p) => (
                  <div key={p.id} className="rounded-xl border border-line p-3.5">
                    <div className="flex items-center gap-3">
                      <Avatar name={p.parent.fullName} size={38} />
                      <div className="min-w-0 flex-1">
                        <Link to={`/admin/families/${p.parentId}`} className="block truncate font-semibold hover:text-primary">
                          {p.parent.fullName}
                        </Link>
                        <div className="truncate text-[13px] text-fg-subtle">
                          {RELATION[p.relation]} · {phone(p.parent.phone)}
                        </div>
                      </div>
                      <Button variant="soft" size="icon-sm" asChild aria-label={tr('Позвонить')}>
                        <a href={`tel:${p.parent.phone}`}>
                          <Phone />
                        </a>
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={tr('Отвязать: {0}', p.parent.fullName)}
                        title={tr('Отвязать от ребёнка')}
                        onClick={() => setUnlinkOf({ id: p.parentId, fullName: p.parent.fullName })}
                      >
                        <Unlink />
                      </Button>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <Badge size="sm" tone={p.parent.status === 'active' ? 'success' : p.parent.status === 'invited' ? 'warning' : 'neutral'}>
                        {p.parent.status ? STATUS_LABEL[p.parent.status] : ''}
                      </Badge>
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={link.isPending && link.variables?.parentId === p.parentId}
                        onClick={() =>
                          link.mutate(
                            { parentId: p.parentId, reset: p.parent.status === 'active' },
                            {
                              onSuccess: (r) =>
                                setInvites([
                                  {
                                    fullName: p.parent.fullName,
                                    phone: p.parent.phone,
                                    url: r.url,
                                    expiresAt: r.expiresAt,
                                    purpose: p.parent.status === 'active' ? 'reset' : 'invite',
                                  },
                                ]),
                            },
                          )
                        }
                      >
                        <KeyRound /> {p.parent.status === 'active' ? tr('Сброс пароля') : tr('Ссылка-приглашение')}
                      </Button>
                    </div>
                  </div>
                ))}
                {!s.parents.length && <EmptyState compact title={tr('Родители не указаны')} />}
              </CardBody>
            </Card>
          </div>
        </TabsContent>
        <TabsContent value="activity">
          <StudentActivity studentId={s.id} />
        </TabsContent>
        <TabsContent value="history">
          <Card>
            <CardBody className="divide-y divide-line">
              {s.history?.map((h) => (
                <KeyValue key={h.id} label={`${date(h.startDate, 'd MMM yyyy')} — ${h.endDate ? date(h.endDate, 'd MMM yyyy') : tr('сейчас')}`}>
                  <Link to={`/admin/groups/${h.groupId}`} className="hover:text-primary">
                    {h.groupName}
                  </Link>
                  {h.endReason && <div className="text-xs font-normal text-fg-subtle">{h.endReason}</div>}
                </KeyValue>
              ))}
              {!s.history?.length && <EmptyState compact title={tr('История пуста')} />}
            </CardBody>
          </Card>
        </TabsContent>
      </Tabs>

      <EditStudentDialog student={s} open={editing} onOpenChange={setEditing} onSaved={invalidate} />
      <EnrollDialog studentId={s.id} open={enrolling} onOpenChange={setEnrolling} onSaved={invalidate} exclude={s.enrollments.map((e) => e.group.id)} />
      <TransferDialog studentId={s.id} fromGroupId={transfer} onClose={() => setTransfer(null)} onSaved={invalidate} />
      <AddParentDialog studentId={s.id} open={addParent} onOpenChange={setAddParent} onSaved={(inv) => (invalidate(), inv && setInvites([inv]))} />
      <InviteLinksDialog items={invites} onClose={() => setInvites([])} />
      <ConfirmDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title={tr('Удалить {0}?', s.fullName)}
        description={tr(
          'Ребёнок пропадёт из групп и списков, открытые договоры закроются сегодняшним днём, новые счета выставляться не будут. Посещаемость и оплаты останутся в отчётах и журнале.',
        )}
        confirmText={tr('Удалить')}
        tone="danger"
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
      <ConfirmDialog
        open={!!unlinkOf}
        onOpenChange={(o) => !o && setUnlinkOf(null)}
        title={tr('Отвязать {0}?', unlinkOf?.fullName ?? '')}
        description={tr('Родитель перестанет видеть этого ребёнка в кабинете. Аккаунт родителя и его другие дети останутся.')}
        confirmText={tr('Отвязать')}
        tone="danger"
        loading={unlink.isPending}
        onConfirm={() => unlinkOf && unlink.mutate(unlinkOf.id)}
      />
    </>
  );
}

function EditStudentDialog({
  student,
  open,
  onOpenChange,
  onSaved,
}: {
  student: Student;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSaved: () => void;
}) {
  const [form, setForm] = React.useState({
    fullName: student.fullName,
        phone: student.phone ?? '',
    birthDate: student.birthDate ?? '',
    school: student.school ?? '',
    notes: student.notes ?? '',
    status: student.status,
    branchId: student.branchId ?? '',
  });
  const [trial,setTrial]=React.useState(()=>trialDefaults(student));
  const branches = useBranches();
  React.useEffect(() => {
    if(open)setTrial(trialDefaults(student));
    if (open)
      setForm({
        fullName: student.fullName,
        phone: student.phone ?? '',
        birthDate: student.birthDate ?? '',
        school: student.school ?? '',
        notes: student.notes ?? '',
        status: student.status,
        branchId: student.branchId ?? '',
      });
  }, [open, student]);
  const save = useMutation({
    mutationFn: () =>
      api(`/students/${student.id}`, {
        method: 'PATCH',
        body: { ...form, ...(form.status==='trial'?trialBody(trial):{}), phone: form.phone.trim() || null, branchId: form.branchId || null, birthDate: form.birthDate || null, school: form.school || null, notes: form.notes || null },
      }),
    onSuccess: () => {
      onSaved();
      onOpenChange(false);
      toast.success(tr('Сохранено'));
    },
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={tr('Данные ученика')}
        footer={
          <Button disabled={form.status==='trial'&&!ready(trial)} loading={save.isPending} onClick={() => save.mutate()}>
            {tr('Сохранить')}
          </Button>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr('ФИО')} className="sm:col-span-2">
            <Input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
          </Field>
          <Field label={tr('Дата рождения')}>
            <Input type="date" value={form.birthDate} onChange={(e) => setForm({ ...form, birthDate: e.target.value })} />
          </Field>
          <Field label={tr('Статус')}>
            <NativeSelect value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as StudentStatus })}>
              {Object.entries(STUDENT_STATUS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          {form.status==='trial'&&<TrialFields value={trial} onChange={setTrial} branchId={form.branchId}/>}
          <Field label={tr('Филиал')}>
            <NativeSelect value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })}>
              <option value="">{tr('Без филиала')}</option>
              {branches.data?.filter((b) => b.isActive).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Телефон ученика" className="sm:col-span-2">
            <Input inputMode="tel" placeholder="+7 701 123 45 67" value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})} />
          </Field>
          <Field label={tr('Школа')} className="sm:col-span-2">
            <Input value={form.school} onChange={(e) => setForm({ ...form, school: e.target.value })} />
          </Field>
          <Field label={tr('Заметки')} className="sm:col-span-2">
            <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function EnrollDialog({
  studentId,
  open,
  onOpenChange,
  onSaved,
  exclude,
}: {
  studentId: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSaved: () => void;
  exclude: string[];
}) {
  const groups = useGroups();
  const [groupId, setGroupId] = React.useState('');
  const [startDate, setStartDate] = React.useState('');
  const save = useMutation({
    mutationFn: () => api(`/groups/${groupId}/students`, { method: 'POST', body: { studentId, startDate: startDate || undefined } }),
    onSuccess: () => {
      onSaved();
      onOpenChange(false);
      toast.success(tr('Ученик добавлен в группу'));
    },
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={tr('Добавить в группу')}
        footer={
          <Button disabled={!groupId} loading={save.isPending} onClick={() => save.mutate()}>
            {tr('Добавить')}
          </Button>
        }
      >
        <div className="grid gap-4">
          <Field label={tr('Группа')}>
            <NativeSelect value={groupId} onChange={(e) => setGroupId(e.target.value)}>
              <option value="">{tr('Выберите группу')}</option>
              {groups.data?.items
                .filter((g) => !exclude.includes(g.id))
                .map((g) => (
                  <option key={g.id} value={g.id} disabled={(g.studentsCount ?? 0) >= g.capacity}>
                    {g.name} · {scheduleLabel(g.schedule)} ({g.studentsCount}/{g.capacity})
                  </option>
                ))}
            </NativeSelect>
          </Field>
          <Field label={tr('С какого числа')} hint={tr('По умолчанию — сегодня')}>
            <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function TransferDialog({
  studentId,
  fromGroupId,
  onClose,
  onSaved,
}: {
  studentId: string;
  fromGroupId: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const groups = useGroups();
  const [toGroupId, setTo] = React.useState('');
  const [d, setD] = React.useState('');
  const save = useMutation({
    mutationFn: () => api(`/groups/${fromGroupId}/transfer`, { method: 'POST', body: { studentId, toGroupId, date: d || undefined } }),
    onSuccess: () => {
      onSaved();
      onClose();
      toast.success(tr('Ученик переведён. История сохранена.'));
    },
  });
  return (
    <Dialog open={!!fromGroupId} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={tr('Перевод в другую группу')}
        description={tr('Старое зачисление закроется накануне даты перевода — история и посещаемость сохранятся.')}
        footer={
          <Button disabled={!toGroupId} loading={save.isPending} onClick={() => save.mutate()}>
            {tr('Перевести')}
          </Button>
        }
      >
        <div className="grid gap-4">
          <Field label={tr('Новая группа')}>
            <NativeSelect value={toGroupId} onChange={(e) => setTo(e.target.value)}>
              <option value="">{tr('Выберите группу')}</option>
              {groups.data?.items
                .filter((g) => g.id !== fromGroupId)
                .map((g) => (
                  <option key={g.id} value={g.id} disabled={(g.studentsCount ?? 0) >= g.capacity}>
                    {g.name} ({g.studentsCount}/{g.capacity})
                  </option>
                ))}
            </NativeSelect>
          </Field>
          <Field label={tr('Дата перевода')} hint={tr('По умолчанию — сегодня')}>
            <Input type="date" value={d} onChange={(e) => setD(e.target.value)} />
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function AddParentDialog({
  studentId,
  open,
  onOpenChange,
  onSaved,
}: {
  studentId: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSaved: (invite: InviteItem | null) => void;
}) {
  const [form, setForm] = React.useState({ fullName: '', phone: '', relation: 'father' as Relation });
  const save = useMutation({
    mutationFn: () =>
      api<{ parent: { fullName: string; phone: string }; invite: InviteLink | null }>(`/students/${studentId}/parents`, { method: 'POST', body: form }),
    onSuccess: (r) => {
      onSaved(r.invite ? { fullName: r.parent.fullName, phone: r.parent.phone, url: r.invite.url, expiresAt: r.invite.expiresAt } : null);
      onOpenChange(false);
      setForm({ fullName: '', phone: '', relation: 'father' });
      toast.success(tr('Родитель привязан'));
    },
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={tr('Добавить родителя')}
        footer={
          <Button loading={save.isPending} disabled={!form.fullName || !form.phone} onClick={() => save.mutate()}>
            {tr('Добавить')}
          </Button>
        }
      >
        <div className="grid gap-4">
          <Field label={tr('ФИО')}>
            <Input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
          </Field>
          <Field label={tr('Телефон')} hint={tr('Если родитель уже есть в системе — ребёнок привяжется к нему')}>
            <Input inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+7 701 123 45 67" />
          </Field>
          <Field label={tr('Кем приходится')}>
            <NativeSelect value={form.relation} onChange={(e) => setForm({ ...form, relation: e.target.value as Relation })}>
              {Object.entries(RELATION).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}
