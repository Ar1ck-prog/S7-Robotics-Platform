import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { addMonths, endOfMonth, format, startOfMonth } from 'date-fns';
import {
  ArrowLeft,
  ArrowRightLeft,
  CalendarCheck2,
  CalendarDays,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  LogOut,
  MoreHorizontal,
  Phone,
  Settings2,
  Trash2,
  UserPlus,
  UsersRound,
} from 'lucide-react';
import * as React from 'react';
import { Link, useParams, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { GroupFormDialog } from '@/components/shared/GroupForm';
import { LessonActions } from '@/components/shared/LessonActions';
import { CreateStudentDialog } from '@/components/shared/StudentForm';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, ListSkeleton, PageHeader, StatTile, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/data';
import { Checkbox, Field, Input, Label, NativeSelect, SearchInput } from '@/components/ui/form';
import { Dialog, DialogContent, Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/overlay';
import { Avatar, Badge, Card, Skeleton } from '@/components/ui/surface';
import { api, type Page } from '@/lib/api';
import { GROUP_STATUS, LESSON_STATUS, scheduleLabel, STUDENT_STATUS, type GroupDetails, type Student } from '@/lib/domain';
import { age, date, phone, time, yearsLabel, dfLocale } from '@/lib/format';
import { useGroups, useLessons } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

export default function GroupPage() {
  const { groupId = '' } = useParams();
  const q = useQuery({ queryKey: ['group', groupId], queryFn: () => api<GroupDetails>(`/groups/${groupId}`) });
  const [settings, setSettings] = React.useState(false);
  const [generate, setGenerate] = React.useState(false);
  const [deleting,setDeleting]=React.useState(false);
  const navigate=useNavigate();
  const qc=useQueryClient();
  const removeForGood=useMutation({
    mutationFn:()=>api('/groups/'+groupId+'/permanent',{method:'DELETE'}),
    onSuccess:()=>{
      setDeleting(false);
      for(const key of ['groups','group','lessons','mentor-trials','programs']) void qc.invalidateQueries({queryKey:[key]});
      toast.success(tr('Группа удалена'));
      navigate('/admin/groups',{replace:true});
    },
    onError:(e)=>toast.error((e as Error).message),
  });
  const archive=useMutation({
    mutationFn:()=>api('/groups/'+groupId,{method:'DELETE'}),
    onSuccess:()=>{
      setDeleting(false);
      for(const key of ['groups','group','lessons','mentor-trials']) void qc.invalidateQueries({queryKey:[key]});
      toast.success('Группа перенесена в архив');
      navigate('/admin/groups',{replace:true});
    },
  });

  if (q.isLoading)
    return (
      <div className="grid gap-4">
        <Skeleton className="h-10 w-72" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-28 rounded-2xl" />
          ))}
        </div>
      </div>
    );
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const g = q.data;

  return (
    <>
      <PageHeader
        back={
          <Link to="/admin/groups" className="mb-2 inline-flex items-center gap-1 text-sm font-semibold text-fg-subtle hover:text-fg">
            <ArrowLeft className="size-4" /> {tr('Группы')}
          </Link>
        }
        title={
          <span className="flex items-center gap-3">
            <span className="size-3.5 rounded-full" style={{ background: g.course.color }} aria-hidden />
            {g.name}
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Badge tone={GROUP_STATUS[g.status].tone} dot>
              {GROUP_STATUS[g.status].label}
            </Badge>
            <span>{g.course.name}</span>
            <span>· {scheduleLabel(g.schedule)}</span>
            <span>
              · {g.branch.name}
              {g.room ? tr(', каб. {0}', g.room) : ''}
            </span>
          </span>
        }
        actions={
          <>
            <Button variant="secondary" onClick={() => setGenerate(true)}>
              <CalendarPlus /> {tr('Построить занятия')}
            </Button>
            <Button variant="secondary" onClick={() => setSettings(true)}>
              <Settings2 /> {tr('Настройки')}
            </Button>
            <Button variant="danger-soft" onClick={()=>setDeleting(true)}><Trash2/> {tr('Удалить группу')}</Button>
          </>
        }
      />

      <Dialog open={deleting} onOpenChange={setDeleting}>
        <DialogContent size="sm" title={tr('Удалить группу «{0}»?', g.name)}
          description={tr('В архиве группа сохранится вместе с учениками, историей и договорами, её можно вернуть. «Удалить совсем» убирает группу из всех списков и её запланированные занятия; так можно удалить только группу без договоров.')}
          footer={<>
            <Button variant="secondary" onClick={()=>setDeleting(false)}>{tr('Отмена')}</Button>
            {g.status!=='archived'&&<Button variant="secondary" loading={archive.isPending} onClick={()=>archive.mutate()}>{tr('В архив')}</Button>}
            <Button variant="danger" loading={removeForGood.isPending} onClick={()=>removeForGood.mutate()}>{tr('Удалить совсем')}</Button>
          </>}/>
      </Dialog>
      <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatTile label={tr('Учеников')} value={`${g.students.length}/${g.capacity}`} icon={<UsersRound />} />
        <StatTile label={tr('Проведено занятий')} value={g.stats.done} icon={<CalendarCheck2 />} tone="success" />
        <StatTile
          label={tr('Впереди')}
          value={g.stats.planned}
          icon={<CalendarDays />}
          hint={g.stats.cancelled ? tr('отменено: {0}', g.stats.cancelled) : undefined}
        />
        <StatTile
          label={tr('Ментор')}
          value={<span className="block truncate text-lg">{g.mentor?.fullName ?? '—'}</span>}
          hint={g.stats.lastProgramNumber ? tr('пройдено уроков: {0}', g.stats.lastProgramNumber) : tr('программа ещё не начата')}
          tone="neutral"
        />
      </div>

      <Tabs defaultValue="students">
        <TabsList>
          <TabsTrigger value="students">
            {tr('Ученики ·')} {g.students.length}
          </TabsTrigger>
          <TabsTrigger value="lessons">{tr('Занятия')}</TabsTrigger>
          {g.programId && <TabsTrigger value="methodology">{tr('Методика')}</TabsTrigger>}
        </TabsList>
        {g.programId && (
          <TabsContent value="methodology">
            <Card className="p-5">
              <div className="text-lg font-bold">{tr('Методика группы')}</div>
              <p className="mt-1 text-sm text-fg-subtle">{tr('Текущая неделя: {0}. Два занятия в неделю; пройдено занятий: {1}', Math.floor((g.stats.lastProgramNumber ?? 0) / 2) + 1, g.stats.lastProgramNumber ?? 0)}</p>
              <Link to={'/admin/methodology/' + g.programId} className="mt-4 inline-block text-sm font-semibold text-primary hover:underline">{tr('Открыть программу и список занятий')}</Link>
            </Card>
          </TabsContent>
        )}
        <TabsContent value="students">
          <Roster group={g} />
        </TabsContent>
        <TabsContent value="lessons">
          <GroupLessons groupId={g.id} />
        </TabsContent>
      </Tabs>

      <GroupFormDialog open={settings} onOpenChange={setSettings} group={g} />
      <GenerateDialog group={g} open={generate} onOpenChange={setGenerate} />
    </>
  );
}

function Roster({ group }: { group: GroupDetails }) {
  const qc = useQueryClient();
  const [adding, setAdding] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  const [transfer, setTransfer] = React.useState<Student | null>(null);
  const unenroll = useMutation({
    mutationFn: (studentId: string) => api(`/groups/${group.id}/students/${studentId}/unenroll`, { method: 'POST', body: {} }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['group', group.id] });
      qc.invalidateQueries({ queryKey: ['groups'] });
      toast.success(tr('Ученик выведен из группы'));
    },
  });
  const full = group.students.length >= group.capacity;

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-4">
        <span className="text-sm text-fg-subtle">{full ? tr('Группа заполнена') : tr('Свободно мест: {0}', group.capacity - group.students.length)}</span>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" disabled={full} onClick={() => setAdding(true)}>
            <UserPlus /> {tr('Из базы')}
          </Button>
          <Button size="sm" disabled={full} onClick={() => setCreating(true)}>
            <UserPlus /> {tr('Новый ученик')}
          </Button>
        </div>
      </div>
      {group.students.length ? (
        <ul className="divide-y divide-line">
          {group.students.map((s) => {
            const a = age(s.birthDate);
            const parent = s.parents?.[0]?.parent;
            return (
              <li key={s.id} className="flex items-center gap-3 px-4 py-3">
                <Avatar name={s.fullName} size={40} />
                <Link to={`/admin/students/${s.id}`} className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-semibold hover:text-primary">{s.fullName}</span>
                    {s.status !== 'active' && (
                      <Badge size="sm" tone={STUDENT_STATUS[s.status].tone}>
                        {STUDENT_STATUS[s.status].label}
                      </Badge>
                    )}
                  </div>
                  <div className="truncate text-[13px] text-fg-subtle">
                    {a !== null ? `${yearsLabel(a)} · ` : ''}
                    {tr('в группе с')} {date(s.startDate, 'd MMM yyyy')}
                    {parent && ` · ${parent.fullName}, ${phone(parent.phone)}`}
                  </div>
                </Link>
                {parent?.phone && (
                  <Button variant="soft" size="icon-sm" asChild aria-label={tr('Позвонить {0}', parent.fullName)}>
                    <a href={`tel:${parent.phone}`}>
                      <Phone />
                    </a>
                  </Button>
                )}
                <Menu>
                  <MenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={tr('Действия')}>
                      <MoreHorizontal />
                    </Button>
                  </MenuTrigger>
                  <MenuContent>
                    <MenuItem onSelect={() => setTransfer(s)}>
                      <ArrowRightLeft /> {tr('Перевести в другую группу')}
                    </MenuItem>
                    <MenuItem danger onSelect={() => unenroll.mutate(s.id)}>
                      <LogOut /> {tr('Вывести из группы')}
                    </MenuItem>
                  </MenuContent>
                </Menu>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState
          icon={<UsersRound />}
          title={tr('В группе пока нет учеников')}
          description={tr('Добавьте ученика из базы или создайте нового вместе с родителем.')}
        />
      )}
      <AddExistingDialog group={group} open={adding} onOpenChange={setAdding} />
      <CreateStudentDialog open={creating} onOpenChange={setCreating} defaultGroupId={group.id} />
      <TransferFromGroup group={group} student={transfer} onClose={() => setTransfer(null)} />
    </Card>
  );
}

function AddExistingDialog({ group, open, onOpenChange }: { group: GroupDetails; open: boolean; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient();
  const [q, setQ] = React.useState('');
  const [startDate, setStartDate] = React.useState('');
  const search = useQuery({
    queryKey: ['students', { q, pick: true }],
    queryFn: () => api<Page<Student>>('/students', { query: { q, pageSize: 20 } }),
    enabled: open,
    placeholderData: keepPreviousData,
  });
  const inGroup = new Set(group.students.map((s) => s.id));
  const enroll = useMutation({
    mutationFn: (studentId: string) => api(`/groups/${group.id}/students`, { method: 'POST', body: { studentId, startDate: startDate || undefined } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['group', group.id] });
      qc.invalidateQueries({ queryKey: ['groups'] });
      qc.invalidateQueries({ queryKey: ['students'] });
      toast.success(tr('Ученик добавлен'));
    },
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={tr('Добавить ученика из базы')} footer={<Button onClick={() => onOpenChange(false)}>{tr('Готово')}</Button>}>
        <div className="grid gap-3">
          <SearchInput placeholder={tr('Имя ребёнка или телефон родителя')} value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          <Field label={tr('Дата начала занятий')} hint={tr('По умолчанию — сегодня')}>
            <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </Field>
          <ul className="grid max-h-80 gap-1 overflow-y-auto">
            {search.data?.items.map((s) => (
              <li key={s.id} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-surface-2">
                <Avatar name={s.fullName} size={34} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{s.fullName}</div>
                  <div className="truncate text-xs text-fg-subtle">{s.enrollments.map((e) => e.group.name).join(', ') || tr('без группы')}</div>
                </div>
                <Button
                  size="sm"
                  variant={inGroup.has(s.id) ? 'ghost' : 'soft'}
                  disabled={inGroup.has(s.id)}
                  loading={enroll.isPending && enroll.variables === s.id}
                  onClick={() => enroll.mutate(s.id)}
                >
                  {inGroup.has(s.id) ? tr('Уже в группе') : tr('Добавить')}
                </Button>
              </li>
            ))}
            {search.data && !search.data.items.length && <li className="py-6 text-center text-sm text-fg-subtle">{tr('Никого не нашли')}</li>}
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function TransferFromGroup({ group, student, onClose }: { group: GroupDetails; student: Student | null; onClose: () => void }) {
  const qc = useQueryClient();
  const groups = useGroups();
  const [to, setTo] = React.useState('');
  const [d, setD] = React.useState('');
  const m = useMutation({
    mutationFn: () => api(`/groups/${group.id}/transfer`, { method: 'POST', body: { studentId: student!.id, toGroupId: to, date: d || undefined } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['group'] });
      qc.invalidateQueries({ queryKey: ['groups'] });
      toast.success(tr('Ученик переведён'));
      onClose();
    },
  });
  return (
    <Dialog open={!!student} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={tr('Перевод: {0}', student?.fullName ?? '')}
        description={tr('История и посещаемость сохранятся.')}
        footer={
          <Button disabled={!to} loading={m.isPending} onClick={() => m.mutate()}>
            {tr('Перевести')}
          </Button>
        }
      >
        <div className="grid gap-4">
          <Field label={tr('Новая группа')}>
            <NativeSelect value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">{tr('Выберите группу')}</option>
              {groups.data?.items
                .filter((x) => x.id !== group.id && x.status !== 'archived')
                .map((x) => (
                  <option key={x.id} value={x.id} disabled={(x.studentsCount ?? 0) >= x.capacity}>
                    {x.name} ({x.studentsCount}/{x.capacity})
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

function GroupLessons({ groupId }: { groupId: string }) {
  const [month, setMonth] = React.useState(() => startOfMonth(new Date()));
  const range = { from: format(month, 'yyyy-MM-dd'), to: format(endOfMonth(month), 'yyyy-MM-dd'), groupId };
  const lessons = useLessons(range);
  const now = Date.now();
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-line p-3">
        <Button variant="ghost" size="icon-sm" aria-label={tr('Предыдущий месяц')} onClick={() => setMonth((m) => addMonths(m, -1))}>
          <ChevronLeft />
        </Button>
        <div className="text-sm font-bold capitalize">{format(month, 'LLLL yyyy', { locale: dfLocale() })}</div>
        <Button variant="ghost" size="icon-sm" aria-label={tr('Следующий месяц')} onClick={() => setMonth((m) => addMonths(m, 1))}>
          <ChevronRight />
        </Button>
      </div>
      {lessons.isLoading ? (
        <div className="p-4">
          <ListSkeleton rows={6} />
        </div>
      ) : lessons.isError ? (
        <ErrorState error={lessons.error} onRetry={() => lessons.refetch()} />
      ) : !lessons.data?.length ? (
        <EmptyState
          compact
          icon={<CalendarDays />}
          title={tr('В этом месяце занятий нет')}
          description={tr('Постройте календарь кнопкой «Построить занятия» вверху.')}
        />
      ) : (
        <ul className="divide-y divide-line">
          {lessons.data.map((l) => {
            const past = new Date(l.startsAt).getTime() < now;
            return (
              <li key={l.id} className={cn('flex items-center gap-3 px-4 py-3', l.status === 'cancelled' && 'opacity-60')}>
                <div
                  className={cn(
                    'grid w-12 shrink-0 place-items-center rounded-xl py-1.5 text-center',
                    past ? 'bg-surface-2 text-fg-muted' : 'bg-primary-soft text-primary-soft-fg',
                  )}
                >
                  <span className="text-[11px] font-semibold uppercase leading-none">{date(l.startsAt, 'EEEEEE')}</span>
                  <span className="tabular text-lg font-extrabold leading-tight">{date(l.startsAt, 'd')}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                    {time(l.startsAt)}–{time(l.endsAt)}
                    {l.programNumber ? (
                      <span className="font-normal text-fg-subtle">
                        {tr('урок №')}
                        {l.programNumber}
                      </span>
                    ) : null}
                    {l.isSubstitution && (
                      <Badge size="sm" tone="warning">
                        {tr('замена')}
                      </Badge>
                    )}
                    {l.originalStartsAt && (
                      <Badge size="sm" tone="outline">
                        {tr('перенос с')} {date(l.originalStartsAt, 'd MMM, HH:mm')}
                      </Badge>
                    )}
                  </div>
                  <div className="truncate text-[13px] text-fg-subtle">
                    {l.mentorName ?? tr('ментор не назначен')}
                    {l.room && tr(' · каб. {0}', l.room)}
                    {l.cancelReason && ` · ${l.cancelReason}`}
                  </div>
                </div>
                <Badge size="sm" tone={LESSON_STATUS[l.status].tone} className="hidden sm:inline-flex">
                  {LESSON_STATUS[l.status].label}
                </Badge>
                <LessonActions lesson={l} />
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function GenerateDialog({ group, open, onOpenChange }: { group: GroupDetails; open: boolean; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient();
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' });
  const [from, setFrom] = React.useState(today);
  const [to, setTo] = React.useState(group.endDate ?? format(addMonths(new Date(), 6), 'yyyy-MM-dd'));
  const [replace, setReplace] = React.useState(false);
  const m = useMutation({
    mutationFn: () =>
      api<{ created: number; removed: number }>(`/groups/${group.id}/lessons/generate`, { method: 'POST', body: { from, to, replaceFuturePlanned: replace } }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['lessons'] });
      qc.invalidateQueries({ queryKey: ['group', group.id] });
      toast.success(tr('Создано занятий: {0}{1}', r.created, r.removed ? tr(', пересоздано: {0}', r.removed) : ''));
      onOpenChange(false);
    },
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={tr('Построить календарь занятий')}
        description={tr('По шаблону: {0}. Уже существующие занятия не дублируются.', scheduleLabel(group.schedule))}
        footer={
          <Button loading={m.isPending} onClick={() => m.mutate()}>
            <CalendarPlus /> {tr('Построить')}
          </Button>
        }
      >
        <div className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tr('С')}>
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label={tr('По')}>
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </Field>
          </div>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3.5">
            <Checkbox checked={replace} onCheckedChange={(v) => setReplace(v === true)} className="mt-0.5" />
            <span>
              <Label className="cursor-pointer">{tr('Пересоздать будущие занятия')}</Label>
              <span className="block text-[13px] text-fg-subtle">
                {tr('Нужно после смены расписания. Удалятся только будущие запланированные занятия без отметок, проведённые не затрагиваются.')}
              </span>
            </span>
          </label>
        </div>
      </DialogContent>
    </Dialog>
  );
}
