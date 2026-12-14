import { useQueryClient } from '@tanstack/react-query';
import { Check, CheckCheck, Clock3, CloudOff, Loader2, Lock, MessageSquare, ShieldQuestion, X } from 'lucide-react';
import * as React from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form';
import { Avatar, Badge, Card } from '@/components/ui/surface';
import { ADMIN_ROLES, useUser } from '@/lib/auth';
import { ATTENDANCE, type AttendanceStatus, flushAttendance, queueMarks, useAttendanceSync, type Workspace, type WorkspaceStudent } from '@/lib/classwork';
import { age, dateTime, yearsLabel } from '@/lib/format';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

const ICONS: Record<AttendanceStatus, React.ComponentType<{ className?: string }>> = {
  present: Check,
  absent: X,
  excused: ShieldQuestion,
  late: Clock3,
};

const SELECTED: Record<AttendanceStatus, string> = {
  present: 'bg-success text-white border-success shadow-[0_4px_14px_-4px] shadow-success/50',
  absent: 'bg-danger text-white border-danger shadow-[0_4px_14px_-4px] shadow-danger/50',
  excused: 'bg-info text-white border-info shadow-[0_4px_14px_-4px] shadow-info/50',
  late: 'bg-warning text-white border-warning shadow-[0_4px_14px_-4px] shadow-warning/50',
};

/**
 * Big-button attendance. Every tap is saved at once; without network marks wait in a local queue
 * and are sent automatically (the server keeps the newest mark by device time).
 */
export function AttendanceSection({ ws }: { ws: Workspace }) {
  const qc = useQueryClient();
  const sync = useAttendanceSync(ws.lesson.id);
  const { canEdit, reason, editableUntil } = ws.attendance;
  const students = ws.students.filter((s) => s.inRoster || s.attendance);

  const statusOf = (s: WorkspaceStudent): AttendanceStatus | null => sync.pending.get(s.id)?.status ?? s.attendance?.status ?? null;
  const commentOf = (s: WorkspaceStudent) => {
    const p = sync.pending.get(s.id);
    return p && p.comment !== undefined ? p.comment : (s.attendance?.comment ?? null);
  };

  const mark = (items: { studentId: string; status: AttendanceStatus; comment?: string | null }[]) => {
    if (!canEdit || !items.length) return;
    queueMarks(items.map((i) => ({ lessonId: ws.lesson.id, ...i })));
    void flushAttendance((id) => {
      void qc.invalidateQueries({ queryKey: ['workspace', id] });
      void qc.invalidateQueries({ queryKey: ['classwork-day'] });
    });
  };

  const marked = students.filter((s) => statusOf(s)).length;
  const present = students.filter((s) => ['present', 'late'].includes(statusOf(s) ?? '')).length;
  const unmarked = students.filter((s) => !statusOf(s));

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3.5 sm:px-5">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-bold">{tr('Посещаемость')}</h2>
          <p className="tabular text-[13px] text-fg-subtle">
            {tr('Отмечено')} {marked} {tr('из')} {students.length}
            {marked > 0 && tr(' · пришли {0}', present)}
          </p>
        </div>
        <SyncBadge online={sync.online} pending={sync.pendingCount} />
        {canEdit && students.length > 0 && (
          <Button
            size="sm"
            variant={unmarked.length ? 'primary' : 'secondary'}
            disabled={!unmarked.length}
            onClick={() => mark(unmarked.map((s) => ({ studentId: s.id, status: 'present' })))}
          >
            <CheckCheck /> {unmarked.length && unmarked.length < students.length ? tr('Остальные пришли') : tr('Все пришли')}
          </Button>
        )}
      </div>

      {!canEdit && reason && (
        <div className="flex items-start gap-2.5 border-b border-line bg-surface-2/60 px-4 py-2.5 text-[13px] text-fg-muted sm:px-5">
          <Lock className="mt-0.5 size-4 shrink-0" /> {reason}
        </div>
      )}
      {canEdit && editableUntil && (
        <div className="sr-only">
          {tr('Отметки можно править до')} {dateTime(editableUntil)}
        </div>
      )}

      {students.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-fg-subtle">{tr('В группе на эту дату нет учеников.')}</p>
      ) : (
        <ul className="divide-y divide-line">
          {students.map((s) => (
            <StudentRow key={s.id} s={s} status={statusOf(s)} comment={commentOf(s)} pending={sync.pending.has(s.id)} disabled={!canEdit} onMark={mark} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function SyncBadge({ online, pending }: { online: boolean; pending: number }) {
  if (!online)
    return (
      <Badge tone="warning">
        <CloudOff /> {tr('Офлайн')}
        {pending ? tr(' · {0} в очереди', pending) : ''}
      </Badge>
    );
  if (pending)
    return (
      <Badge tone="info">
        <Loader2 className="animate-spin" /> {tr('Сохраняем…')}
      </Badge>
    );
  return null;
}

function StudentRow({
  s,
  status,
  comment,
  pending,
  disabled,
  onMark,
}: {
  s: WorkspaceStudent;
  status: AttendanceStatus | null;
  comment: string | null;
  pending: boolean;
  disabled: boolean;
  onMark: (items: { studentId: string; status: AttendanceStatus; comment?: string | null }[]) => void;
}) {
  const [showComment, setShowComment] = React.useState(!!comment);
  const [draft, setDraft] = React.useState(comment ?? '');
  React.useEffect(() => setDraft(comment ?? ''), [comment]);
  const years = age(s.birthDate);
  const role = useUser().role;

  return (
    <li className={cn('px-4 py-3.5 sm:px-5', !s.inRoster && 'opacity-60')}>
      <div className="flex items-center gap-3">
        <Avatar name={s.fullName} size={40} />
        <div className="min-w-0 flex-1">
          <Link to={`${ADMIN_ROLES.includes(role) ? '/admin/students' : '/mentor/students'}/${s.id}`} className="block truncate font-semibold hover:text-primary">
            {s.fullName}
          </Link>
          <div className="truncate text-[13px] text-fg-subtle">
            {years !== null ? yearsLabel(years) : ''}
            {!s.inRoster && tr(' · уже не в группе')}
            {s.notes && <span title={s.notes}> · {s.notes}</span>}
          </div>
        </div>
        {pending && <Loader2 className="size-4 animate-spin text-fg-subtle" aria-label={tr('Сохраняется')} />}
        <button
          type="button"
          onClick={() => setShowComment((v) => !v)}
          className={cn(
            'grid size-9 place-items-center rounded-lg text-fg-subtle hover:bg-surface-2 hover:text-fg',
            (showComment || comment) && 'text-primary',
          )}
          aria-label={tr('Комментарий')}
          aria-expanded={showComment}
        >
          <MessageSquare className="size-[18px]" />
        </button>
      </div>
      <div className="mt-2.5 grid grid-cols-4 gap-1.5 sm:gap-2" role="radiogroup" aria-label={tr('Посещаемость: {0}', s.fullName)}>
        {(Object.keys(ATTENDANCE) as AttendanceStatus[]).map((st) => {
          const Icon = ICONS[st];
          const active = status === st;
          return (
            <button
              key={st}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled}
              onClick={() => !active && onMark([{ studentId: s.id, status: st }])}
              className={cn(
                'flex h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl border text-[11px] font-semibold transition-all duration-150 active:scale-[0.97] sm:h-11 sm:flex-row sm:gap-1.5 sm:text-[13px]',
                active ? SELECTED[st] : 'border-line bg-surface text-fg-muted hover:border-line-strong hover:text-fg',
                disabled && !active && 'opacity-50',
                disabled && 'cursor-not-allowed active:scale-100',
              )}
            >
              <Icon className="size-[18px] shrink-0" />
              <span className="truncate">
                <span className="sm:hidden">{ATTENDANCE[st].short}</span>
                <span className="hidden sm:inline">{ATTENDANCE[st].label}</span>
              </span>
            </button>
          );
        })}
      </div>
      {showComment && (
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (status) onMark([{ studentId: s.id, status, comment: draft }]);
          }}
        >
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={status ? tr('Например: ушёл раньше, болеет') : tr('Сначала отметьте посещаемость')}
            disabled={disabled || !status}
            maxLength={255}
          />
          <Button type="submit" variant="secondary" disabled={disabled || !status || draft === (comment ?? '')}>
            {tr('Сохранить')}
          </Button>
        </form>
      )}
      {!showComment && comment && (
        <p className="mt-1.5 flex items-start gap-1.5 text-[13px] text-fg-muted">
          <MessageSquare className="mt-0.5 size-3.5 shrink-0" /> {comment}
        </p>
      )}
    </li>
  );
}
