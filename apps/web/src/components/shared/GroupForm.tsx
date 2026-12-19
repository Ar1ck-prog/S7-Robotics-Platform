import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, Input, Label, NativeSelect } from '@/components/ui/form';
import { ConfirmDialog, Dialog, DialogContent } from '@/components/ui/overlay';
import { ApiError, api } from '@/lib/api';
import { GROUP_STATUS, type Group, type GroupStatus, type ScheduleSlot } from '@/lib/domain';
import { WEEKDAYS_FULL } from '@/lib/format';
import { useBranches, useCourses, useMentors, usePrograms } from '@/lib/queries';
import { tr } from '@/lib/i18n';

interface Draft {
  name: string;
  courseId: string;
  branchId: string;
  mentorId: string;
  room: string;
  capacity: number;
  status: GroupStatus;
  startDate: string;
  endDate: string;
  schedule: ScheduleSlot[];
  programId: string;
  programStartNumber: number;
}

const todayIso = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' });
const plusMonths = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00`);
  d.setMonth(d.getMonth() + n);
  return d.toLocaleDateString('sv-SE');
};

function fromGroup(g?: Group): Draft {
  return {
    name: g?.name ?? '',
    courseId: g?.courseId ?? '',
    branchId: g?.branchId ?? '',
    mentorId: g?.mentorId ?? '',
    room: g?.room ?? '',
    capacity: g?.capacity ?? 5,
    status: g?.status ?? 'recruiting',
    programId: g?.programId ?? '',
    programStartNumber: g?.programStartNumber ?? 1,
    startDate: g?.startDate ?? todayIso(),
    endDate: g?.endDate ?? '',
    schedule: g?.schedule?.length ? g.schedule : [{ weekday: 2, startTime: '16:00', durationMin: 90 }],
  };
}

/** Create or edit a group. On creation it can immediately build the lesson calendar from the weekly template. */
export function GroupFormDialog({
  open,
  onOpenChange,
  group,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  group?: Group;
  onSaved?: (g: Group) => void;
}) {
  const qc = useQueryClient();
  const courses = useCourses();
  const branches = useBranches();
  const mentors = useMentors();
  const programs = usePrograms();
  const [d, setD] = React.useState<Draft>(() => fromGroup(group));
  const [generate, setGenerate] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    const next = fromGroup(group);
    if (!group) {
      next.courseId ||= courses.data?.[0]?.id ?? '';
      next.branchId ||= branches.data?.[0]?.id ?? '';
    }
    setD(next);
    setError(null);
  }, [open, group, courses.data, branches.data]);

  // centre rule: a new group opens only when the others of the course and branch are full; the admin may override
  const [freePlaces, setFreePlaces] = React.useState<string | null>(null);
  const save = useMutation({
    mutationFn: async (force: boolean = false) => {
      const body = {
        ...d,
        ...(force && !group ? { allowWithFreePlaces: true } : {}),
        mentorId: d.mentorId || null,
        programId: d.programId || null,
        room: d.room || undefined,
        startDate: d.startDate || null,
        endDate: d.endDate || null,
      };
      const saved = group ? await api<Group>(`/groups/${group.id}`, { method: 'PATCH', body }) : await api<Group>('/groups', { method: 'POST', body });
      let created = 0;
      if (!group && generate && d.schedule.length) {
        const from = d.startDate || todayIso();
        const r = await api<{ created: number }>(`/groups/${saved.id}/lessons/generate`, {
          method: 'POST',
          body: { from, to: d.endDate || plusMonths(from, 6) },
        });
        created = r.created;
      }
      return { saved, created };
    },
    onSuccess: ({ saved, created }) => {
      qc.invalidateQueries({ queryKey: ['groups'] });
      qc.invalidateQueries({ queryKey: ['group', saved.id] });
      qc.invalidateQueries({ queryKey: ['lessons'] });
      toast.success(group ? tr('Группа сохранена') : created ? tr('Группа создана, занятий в календаре: {0}', created) : tr('Группа создана'));
      setFreePlaces(null);
      onSaved?.(saved);
      onOpenChange(false);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409 && (e.details as { code?: string } | undefined)?.code === 'GROUPS_HAVE_FREE_PLACES') {
        setFreePlaces(e.message);
        return;
      }
      setFreePlaces(null);
      setError((e as Error).message);
    },
  });

  const setSlot = (i: number, patch: Partial<ScheduleSlot>) =>
    setD((x) => ({ ...x, schedule: x.schedule.map((s, idx) => (idx === i ? { ...s, ...patch } : s)) }));
  const scheduleChanged = group && JSON.stringify(group.schedule) !== JSON.stringify(d.schedule);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="lg"
        title={group ? tr('Настройки группы') : tr('Новая группа')}
        description={group ? undefined : tr('Расписание — шаблон недели. По нему автоматически строится календарь занятий.')}
        footer={
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              {tr('Отмена')}
            </Button>
            <Button loading={save.isPending} disabled={d.name.trim().length < 2 || !d.courseId || !d.branchId} onClick={() => save.mutate(false)}>
              {group ? tr('Сохранить') : tr('Создать группу')}
            </Button>
          </>
        }
      >
        <div className="grid gap-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tr('Название')} htmlFor="g-name" required className="sm:col-span-2">
              <Input
                id="g-name"
                value={d.name}
                onChange={(e) => setD({ ...d, name: e.target.value })}
                placeholder={tr('LEGO A · Вт/Чт 16:00')}
                autoFocus={!group}
              />
            </Field>
            <Field label={tr('Курс')} htmlFor="g-course" required>
              <NativeSelect id="g-course" value={d.courseId} onChange={(e) => setD({ ...d, courseId: e.target.value })}>
                <option value="">{tr('Выберите курс')}</option>
                {courses.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label={tr('Филиал')} htmlFor="g-branch" required>
              <NativeSelect id="g-branch" value={d.branchId} onChange={(e) => setD({ ...d, branchId: e.target.value })}>
                {branches.data?.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label={tr('Ментор')} htmlFor="g-mentor" hint={group ? tr('Смена ментора переназначит будущие занятия') : undefined}>
              <NativeSelect id="g-mentor" value={d.mentorId} onChange={(e) => setD({ ...d, mentorId: e.target.value })}>
                <option value="">{tr('Не назначен')}</option>
                {mentors.data?.items
                  .filter((m) => m.status !== 'blocked')
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.fullName}
                    </option>
                  ))}
              </NativeSelect>
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label={tr('Кабинет')} htmlFor="g-room">
                <Input id="g-room" value={d.room} onChange={(e) => setD({ ...d, room: e.target.value })} placeholder="№2" />
              </Field>
              <Field label={tr('Мест')} htmlFor="g-cap">
                <Input id="g-cap" type="number" min={1} max={100} value={d.capacity} onChange={(e) => setD({ ...d, capacity: Number(e.target.value) || 1 })} />
              </Field>
            </div>
            <Field label={tr('Программа методики')} htmlFor="g-program" hint={tr('Каждое занятие получит следующий урок программы')}>
              <NativeSelect id="g-program" value={d.programId} onChange={(e) => setD({ ...d, programId: e.target.value })}>
                <option value="">{tr('Без программы')}</option>
                {programs.data
                  ?.filter((p) => !d.courseId || !p.courseId || p.courseId === d.courseId)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.lessonsCount})
                    </option>
                  ))}
              </NativeSelect>
            </Field>
            <Field label={tr('Начать с урока №')} htmlFor="g-pstart">
              <Input
                id="g-pstart"
                type="number"
                min={1}
                value={d.programStartNumber}
                onChange={(e) => setD({ ...d, programStartNumber: Math.max(1, Number(e.target.value) || 1) })}
              />
            </Field>
            <Field label={tr('Старт')} htmlFor="g-start">
              <Input id="g-start" type="date" value={d.startDate} onChange={(e) => setD({ ...d, startDate: e.target.value })} />
            </Field>
            <Field label={tr('Окончание')} htmlFor="g-end" hint={tr('Можно оставить пустым')}>
              <Input id="g-end" type="date" value={d.endDate} onChange={(e) => setD({ ...d, endDate: e.target.value })} />
            </Field>
            {group && (
              <Field label={tr('Статус')} htmlFor="g-status">
                <NativeSelect id="g-status" value={d.status} onChange={(e) => setD({ ...d, status: e.target.value as GroupStatus })}>
                  {Object.entries(GROUP_STATUS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            )}
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <h4 className="text-sm font-bold">{tr('Расписание на неделю')}</h4>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setD((x) => ({
                    ...x,
                    schedule: [...x.schedule, { weekday: 4, startTime: x.schedule[0]?.startTime ?? '16:00', durationMin: x.schedule[0]?.durationMin ?? 90 }],
                  }))
                }
              >
                <Plus /> {tr('Добавить день')}
              </Button>
            </div>
            <div className="grid gap-2">
              {d.schedule.map((s, i) => (
                <div key={i} className="grid grid-cols-[minmax(0,1fr)_110px_110px_auto] items-center gap-2 rounded-xl border border-line bg-surface-2/40 p-2.5">
                  <NativeSelect aria-label={tr('День недели')} value={s.weekday} onChange={(e) => setSlot(i, { weekday: Number(e.target.value) })}>
                    {WEEKDAYS_FULL.map((w, idx) => (
                      <option key={w} value={idx + 1}>
                        {w}
                      </option>
                    ))}
                  </NativeSelect>
                  <Input aria-label={tr('Время начала')} type="time" value={s.startTime} onChange={(e) => setSlot(i, { startTime: e.target.value })} />
                  <NativeSelect aria-label={tr('Длительность')} value={s.durationMin} onChange={(e) => setSlot(i, { durationMin: Number(e.target.value) })}>
                    {[45, 60, 75, 90, 120, 150, 180].map((m) => (
                      <option key={m} value={m}>
                        {m} {tr('мин')}
                      </option>
                    ))}
                  </NativeSelect>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={tr('Убрать день')}
                    disabled={d.schedule.length === 1}
                    onClick={() => setD((x) => ({ ...x, schedule: x.schedule.filter((_, idx) => idx !== i) }))}
                  >
                    <Trash2 />
                  </Button>
                </div>
              ))}
            </div>
            {scheduleChanged && (
              <p className="mt-2 rounded-xl bg-warning-soft px-3 py-2 text-[13px] font-medium text-warning">
                {tr('Расписание изменено. После сохранения пересоздайте будущие занятия на вкладке «Занятия» — проведённые не пострадают.')}
              </p>
            )}
          </div>

          {!group && (
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3.5">
              <Checkbox checked={generate} onCheckedChange={(v) => setGenerate(v === true)} className="mt-0.5" />
              <span>
                <Label className="cursor-pointer">{tr('Сразу построить календарь занятий')}</Label>
                <span className="block text-[13px] text-fg-subtle">
                  {tr('От даты старта до окончания (или на 6 месяцев вперёд). Номера уроков программы проставятся автоматически.')}
                </span>
              </span>
            </label>
          )}
          {error && (
            <div role="alert" className="rounded-xl bg-danger-soft px-3.5 py-3 text-sm font-medium text-danger">
              {error}
            </div>
          )}
        </div>
      </DialogContent>
      <ConfirmDialog
        open={freePlaces != null}
        onOpenChange={(v) => !v && setFreePlaces(null)}
        title={tr('В группах ещё есть места')}
        description={
          <>
            {freePlaces}
            <br />
            {tr('Правило центра: не больше 5 детей в группе, новая группа открывается, когда старые заполнены. Всё равно создать?')}
          </>
        }
        confirmText={tr('Создать всё равно')}
        loading={save.isPending}
        onConfirm={() => save.mutate(true)}
      />
    </Dialog>
  );
}
