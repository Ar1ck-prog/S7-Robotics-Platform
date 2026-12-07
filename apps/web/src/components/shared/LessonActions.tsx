import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Ban, CalendarClock, ClipboardCheck, MoreHorizontal, RotateCcw, Trash2, UserRoundCog } from 'lucide-react';
import { useNavigate } from 'react-router';
import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, Input, Label, NativeSelect, Textarea } from '@/components/ui/form';
import { ConfirmDialog, Dialog, DialogContent, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import type { LessonView } from '@/lib/domain';
import { useMentors } from '@/lib/queries';
import { tr } from '@/lib/i18n';

type Mode = 'cancel' | 'move' | 'substitute' | 'delete' | null;

function useInvalidate() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['lessons'] });
    qc.invalidateQueries({ queryKey: ['group'] });
    qc.invalidateQueries({ queryKey: ['groups'] });
  };
}

/** Admin actions on one lesson: reschedule, substitute mentor, cancel/restore, delete. */
export function LessonActions({ lesson, trigger }: { lesson: LessonView; trigger?: React.ReactNode }) {
  const [mode, setMode] = React.useState<Mode>(null);
  const navigate = useNavigate();
  const invalidate = useInvalidate();
  const restore = useMutation({
    mutationFn: () => api(`/lessons/${lesson.id}/restore`, { method: 'POST' }),
    onSuccess: () => {
      invalidate();
      toast.success(tr('Занятие восстановлено'));
    },
  });
  const remove = useMutation({
    mutationFn: () => api(`/lessons/${lesson.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      invalidate();
      setMode(null);
      toast.success(tr('Занятие удалено'));
    },
  });
  const isPast = new Date(lesson.startsAt).getTime() < Date.now();

  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          {trigger ?? (
            <Button variant="ghost" size="icon-sm" aria-label={tr('Действия с занятием')}>
              <MoreHorizontal />
            </Button>
          )}
        </MenuTrigger>
        <MenuContent>
          <MenuItem onSelect={() => navigate(`/admin/lessons/${lesson.id}`)}>
            <ClipboardCheck /> {tr('Посещаемость и фидбэк')}
          </MenuItem>
          <MenuSeparator />
          {lesson.status === 'cancelled' ? (
            <MenuItem onSelect={() => restore.mutate()}>
              <RotateCcw /> {tr('Вернуть занятие')}
            </MenuItem>
          ) : (
            <>
              <MenuItem onSelect={() => setMode('move')}>
                <CalendarClock /> {tr('Перенести')}
              </MenuItem>
              <MenuItem onSelect={() => setMode('substitute')}>
                <UserRoundCog /> {tr('Замена ментора')}
              </MenuItem>
              <MenuItem onSelect={() => setMode('cancel')}>
                <Ban /> {tr('Отменить')}
              </MenuItem>
            </>
          )}
          {!isPast && lesson.status === 'planned' && (
            <>
              <MenuSeparator />
              <MenuItem danger onSelect={() => setMode('delete')}>
                <Trash2 /> {tr('Удалить из календаря')}
              </MenuItem>
            </>
          )}
        </MenuContent>
      </Menu>
      <CancelDialog lesson={lesson} open={mode === 'cancel'} onClose={() => setMode(null)} onDone={invalidate} />
      <MoveDialog lesson={lesson} open={mode === 'move'} onClose={() => setMode(null)} onDone={invalidate} />
      <SubstituteDialog lesson={lesson} open={mode === 'substitute'} onClose={() => setMode(null)} onDone={invalidate} />
      <ConfirmDialog
        open={mode === 'delete'}
        onOpenChange={(o) => !o && setMode(null)}
        title={tr('Удалить занятие?')}
        description={tr('Занятие исчезнет из календаря, номера следующих уроков программы сдвинутся. Если занятие просто не состоится — лучше отменить его.')}
        confirmText={tr('Удалить')}
        tone="danger"
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </>
  );
}

function CancelDialog({ lesson, open, onClose, onDone }: { lesson: LessonView; open: boolean; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = React.useState('');
  const [byCenter, setByCenter] = React.useState(true);
  const m = useMutation({
    mutationFn: () => api(`/lessons/${lesson.id}/cancel`, { method: 'POST', body: { reason, byCenter } }),
    onSuccess: () => {
      onDone();
      onClose();
      setReason('');
      toast.success(tr('Занятие отменено. Номера уроков программы сдвинуты.'));
    },
  });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={tr('Отменить занятие')}
        description={tr('Урок программы перейдёт на следующее занятие группы.')}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {tr('Не отменять')}
            </Button>
            <Button variant="danger" loading={m.isPending} disabled={reason.trim().length < 2} onClick={() => m.mutate()}>
              {tr('Отменить занятие')}
            </Button>
          </>
        }
      >
        <div className="grid gap-4">
          <Field label={tr('Причина')} htmlFor="c-reason" required>
            <Textarea id="c-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={tr('Праздничный день, болезнь ментора…')} />
          </Field>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3.5">
            <Checkbox checked={byCenter} onCheckedChange={(v) => setByCenter(v === true)} className="mt-0.5" />
            <span>
              <Label className="cursor-pointer">{tr('По инициативе центра')}</Label>
              <span className="block text-[13px] text-fg-subtle">{tr('Такие отмены всегда компенсируются родителям при перерасчёте.')}</span>
            </span>
          </label>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function MoveDialog({ lesson, open, onClose, onDone }: { lesson: LessonView; open: boolean; onClose: () => void; onDone: () => void }) {
  const duration = Math.round((new Date(lesson.endsAt).getTime() - new Date(lesson.startsAt).getTime()) / 60000);
  const [form, setForm] = React.useState({ date: lesson.date, startTime: lesson.startTime, durationMin: duration, room: lesson.room ?? '' });
  React.useEffect(() => {
    if (open) setForm({ date: lesson.date, startTime: lesson.startTime, durationMin: duration, room: lesson.room ?? '' });
  }, [open, lesson, duration]);
  const m = useMutation({
    mutationFn: () => api(`/lessons/${lesson.id}`, { method: 'PATCH', body: { ...form, room: form.room || null } }),
    onSuccess: () => {
      onDone();
      onClose();
      toast.success(tr('Занятие перенесено'));
    },
  });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={tr('Перенос занятия')}
        description={tr('Методика откроется ментору заново — за установленное время до нового начала.')}
        footer={
          <Button loading={m.isPending} onClick={() => m.mutate()}>
            {tr('Перенести')}
          </Button>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr('Дата')} htmlFor="m-date">
            <Input id="m-date" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </Field>
          <Field label={tr('Время')} htmlFor="m-time">
            <Input id="m-time" type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} />
          </Field>
          <Field label={tr('Длительность, мин')} htmlFor="m-dur">
            <Input
              id="m-dur"
              type="number"
              min={15}
              max={360}
              value={form.durationMin}
              onChange={(e) => setForm({ ...form, durationMin: Number(e.target.value) })}
            />
          </Field>
          <Field label={tr('Кабинет')} htmlFor="m-room">
            <Input id="m-room" value={form.room} onChange={(e) => setForm({ ...form, room: e.target.value })} />
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SubstituteDialog({ lesson, open, onClose, onDone }: { lesson: LessonView; open: boolean; onClose: () => void; onDone: () => void }) {
  const mentors = useMentors();
  const [mentorId, setMentorId] = React.useState(lesson.mentorId ?? '');
  React.useEffect(() => {
    if (open) setMentorId(lesson.mentorId ?? '');
  }, [open, lesson]);
  const m = useMutation({
    mutationFn: () => api(`/lessons/${lesson.id}`, { method: 'PATCH', body: { mentorId: mentorId || null } }),
    onSuccess: () => {
      onDone();
      onClose();
      toast.success(tr('Ментор на занятие назначен'));
    },
  });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={tr('Замена ментора')}
        description={tr('Только на это занятие. Заменяющий ментор получит доступ к группе и методике урока.')}
        footer={
          <Button loading={m.isPending} disabled={mentorId === (lesson.mentorId ?? '')} onClick={() => m.mutate()}>
            {tr('Назначить')}
          </Button>
        }
      >
        <Field label={tr('Ментор')} htmlFor="s-mentor">
          <NativeSelect id="s-mentor" value={mentorId} onChange={(e) => setMentorId(e.target.value)}>
            <option value="">{tr('Не назначен')}</option>
            {mentors.data?.items
              .filter((u) => u.status !== 'blocked')
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName}
                </option>
              ))}
          </NativeSelect>
        </Field>
      </DialogContent>
    </Dialog>
  );
}
