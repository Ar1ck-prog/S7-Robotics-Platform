import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, ImagePlus, Loader2, PlayCircle, Plus, Send, Sparkles, Trash2 } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { AiPolishButton } from '@/components/ai/AiPolishButton';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/form';
import { Avatar, Badge, Card, Progress } from '@/components/ui/surface';
import { api, ApiError, uploadWithProgress } from '@/lib/api';
import { ATTENDANCE, type FeedbackMediaItem, type Workspace, type WorkspaceStudent } from '@/lib/classwork';
import type { Skill } from '@/lib/domain';
import { dateTime, time } from '@/lib/format';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

/** Debounced autosave: drafts survive a closed tab and a bad connection retry. */
function useAutosave<T>(save: (v: T) => Promise<unknown>, delay = 1200) {
  const [state, setState] = React.useState<SaveState>('idle');
  const pending = React.useRef<T | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  const flush = React.useCallback(async () => {
    clearTimeout(timer.current);
    const v = pending.current;
    if (v === null) return;
    pending.current = null;
    setState('saving');
    try {
      await save(v);
      setState(pending.current ? 'dirty' : 'saved');
    } catch {
      pending.current = pending.current ?? v;
      setState('error');
      timer.current = setTimeout(() => void flush(), 5000);
    }
  }, [save]);
  const push = React.useCallback(
    (v: T) => {
      pending.current = v;
      setState('dirty');
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), delay);
    },
    [flush, delay],
  );
  React.useEffect(() => () => clearTimeout(timer.current), []);
  return { state, push, flush };
}

export function FeedbackSection({ ws }: { ws: Workspace }) {
  const qc = useQueryClient();
  const lessonId = ws.lesson.id;
  const early = Date.now() < new Date(ws.lesson.startsAt).getTime() - 30 * 60_000;
  const cancelled = ws.lesson.status === 'cancelled';
  const [text, setText] = React.useState(ws.feedback.text);
  const [skillIds, setSkillIds] = React.useState<string[]>(ws.feedback.skillIds);
  const [changedSinceSend, setChangedSinceSend] = React.useState(!!ws.feedback.sentAt && !!ws.feedback.updatedAt && ws.feedback.updatedAt > ws.feedback.sentAt);

  const save = React.useCallback((body: object) => api(`/lessons/${lessonId}/feedback`, { method: 'PUT', body }), [lessonId]);
  const groupSave = useAutosave<{ text: string; skillIds: string[] }>(React.useCallback((g) => save({ group: g }), [save]));

  const update = (patch: Partial<{ text: string; skillIds: string[] }>) => {
    const next = { text: patch.text ?? text, skillIds: patch.skillIds ?? skillIds };
    if (patch.text !== undefined) setText(patch.text);
    if (patch.skillIds) setSkillIds(patch.skillIds);
    groupSave.push(next);
    if (ws.feedback.sentAt) setChangedSinceSend(true);
  };

  const send = useMutation({
    mutationFn: async () => {
      await groupSave.flush();
      return api<{ sentAt: string; notified: number; unchanged?: boolean }>(`/lessons/${lessonId}/feedback/send`, { method: 'POST' });
    },
    onSuccess: (r) => {
      setChangedSinceSend(false);
      toast.success(
        r.unchanged
          ? tr('Изменений нет — родители уже видят этот отчёт')
          : tr('Отправлено. Уведомления получили {0} родител{1}', r.notified, r.notified === 1 ? tr('ь') : r.notified < 5 ? tr('я') : tr('ей')),
      );
      void qc.invalidateQueries({ queryKey: ['workspace', lessonId] });
      void qc.invalidateQueries({ queryKey: ['classwork-day'] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : tr('Не удалось отправить')),
  });

  if (cancelled) return null;
  if (early)
    return (
      <Card className="p-5 text-sm text-fg-muted">
        {tr('Фидбэк для родителей можно будет написать во время урока или после него — с')}{' '}
        {time(new Date(new Date(ws.lesson.startsAt).getTime() - 30 * 60_000))}.
      </Card>
    );

  const kids = ws.students.filter((s) => s.inRoster);
  const lessonSkills = ws.skills.filter((s) => ws.lessonSkillIds.includes(s.id));
  const otherSkills = ws.skills.filter((s) => !ws.lessonSkillIds.includes(s.id));

  return (
    // minmax(0,1fr): the scrolling row of templates must not stretch the card past the phone screen
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <Card className="p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-bold">{tr('Отчёт для родителей')}</h2>
            <p className="text-[13px] text-fg-subtle">{tr('Общий текст увидят родители всех детей группы.')}</p>
          </div>
          <SaveIndicator state={groupSave.state} />
        </div>
        <Textarea
          className="mt-3 min-h-28 text-[15px]"
          value={text}
          onChange={(e) => update({ text: e.target.value })}
          onBlur={() => void groupSave.flush()}
          placeholder={tr('Что делали на уроке, что получилось, что повторить дома…')}
          maxLength={5000}
          aria-label={tr('Общий текст для группы')}
        />
        <div className="mt-2 flex items-center gap-2">
          <AiPolishButton lessonId={lessonId} skillIds={skillIds} text={text} onResult={(t) => update({ text: t })} />
        </div>
        {ws.feedback.templates.length > 0 && (
          <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">
            {ws.feedback.templates.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => update({ text: text.trim() ? `${text.trim()} ${t}` : t })}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-dashed border-line-strong px-3 py-1 text-[12px] font-medium text-fg-muted transition-colors hover:border-primary hover:text-primary"
              >
                <Plus className="size-3" /> {t}
              </button>
            ))}
          </div>
        )}

        <div className="mt-5">
          <h3 className="mb-2 flex items-center gap-2 text-[13px] font-bold uppercase tracking-wide text-fg-subtle">
            <Sparkles className="size-4" /> {tr('Освоенные навыки')}
          </h3>
          <SkillChips
            skills={lessonSkills.length ? lessonSkills : ws.skills.slice(0, 8)}
            more={lessonSkills.length ? otherSkills : ws.skills.slice(8)}
            value={skillIds}
            onChange={(v) => update({ skillIds: v })}
          />
        </div>

        <MediaGrid lessonId={lessonId} initial={ws.feedback.media} onChange={() => ws.feedback.sentAt && setChangedSinceSend(true)} />
      </Card>

      {kids.length > 0 && (
        <Card className="overflow-hidden">
          <div className="border-b border-line px-4 py-3.5 sm:px-5">
            <h2 className="text-[15px] font-bold">{tr('Личные заметки')}</h2>
            <p className="text-[13px] text-fg-subtle">{tr('Каждый родитель видит только заметку о своём ребёнке. Необязательно.')}</p>
          </div>
          <ul className="divide-y divide-line">
            {kids.map((s) => (
              <StudentNote
                key={s.id}
                s={s}
                lessonId={lessonId}
                skills={ws.skills}
                lessonSkillIds={ws.lessonSkillIds}
                save={save}
                onChange={() => ws.feedback.sentAt && setChangedSinceSend(true)}
              />
            ))}
          </ul>
        </Card>
      )}

      <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+76px)] z-20 lg:bottom-4">
        <Card className="flex flex-wrap items-center gap-3 p-3 shadow-pop sm:p-3.5">
          <div className="min-w-0 flex-1 text-[13px]">
            {ws.feedback.sentAt ? (
              <span className="flex items-center gap-1.5 font-semibold text-success">
                <Check className="size-4" /> {tr('Отправлено')} {dateTime(ws.feedback.sentAt)}
                {changedSinceSend && <span className="font-medium text-fg-muted">{tr('· есть изменения')}</span>}
              </span>
            ) : (
              <span className="text-fg-muted">{tr('Родители получат уведомление и увидят отчёт в кабинете.')}</span>
            )}
          </div>
          <Button onClick={() => send.mutate()} loading={send.isPending} disabled={!!ws.feedback.sentAt && !changedSinceSend} className="w-full sm:w-auto">
            <Send /> {ws.feedback.sentAt ? tr('Отправить обновление') : tr('Отправить родителям')}
          </Button>
        </Card>
      </div>
    </div>
  );
}

function SaveIndicator({ state }: { state: SaveState }) {
  if (state === 'idle') return null;
  return (
    <span className={cn('flex shrink-0 items-center gap-1 text-xs font-medium', state === 'error' ? 'text-danger' : 'text-fg-subtle')} aria-live="polite">
      {state === 'saving' && <Loader2 className="size-3.5 animate-spin" />}
      {state === 'saved' && <Check className="size-3.5 text-success" />}
      {state === 'dirty' ? tr('Черновик…') : state === 'saving' ? tr('Сохраняем') : state === 'saved' ? tr('Черновик сохранён') : tr('Нет связи, повторим')}
    </span>
  );
}

function SkillChips({ skills, more = [], value, onChange }: { skills: Skill[]; more?: Skill[]; value: string[]; onChange: (v: string[]) => void }) {
  const [showMore, setShowMore] = React.useState(false);
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  const list = showMore ? [...skills, ...more] : [...skills, ...more.filter((s) => value.includes(s.id))];
  return (
    <div className="flex flex-wrap gap-1.5">
      {list.map((s) => {
        const on = value.includes(s.id);
        return (
          <button
            key={s.id}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(s.id)}
            className={cn(
              'inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-semibold transition-all duration-150 active:scale-[0.97]',
              on ? 'border-primary bg-primary text-primary-fg' : 'border-line bg-surface text-fg-muted hover:border-line-strong hover:text-fg',
            )}
          >
            {on && <Check className="size-3.5" />} {s.name}
          </button>
        );
      })}
      {more.length > 0 && !showMore && (
        <button type="button" onClick={() => setShowMore(true)} className="h-9 rounded-full px-3 text-[13px] font-semibold text-primary hover:underline">
          {tr('Ещё навыки')}
        </button>
      )}
    </div>
  );
}

function MediaGrid({ lessonId, initial, onChange }: { lessonId: string; initial: FeedbackMediaItem[]; onChange: () => void }) {
  const [items, setItems] = React.useState(initial);
  const [progress, setProgress] = React.useState<number | null>(null);
  const input = React.useRef<HTMLInputElement>(null);

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    for (const [i, file] of [...files].entries()) {
      const form = new FormData();
      form.append('file', file);
      try {
        const item = await uploadWithProgress<FeedbackMediaItem>(`/lessons/${lessonId}/feedback/media`, form, (p) =>
          setProgress(Math.round(((i + p / 100) / files.length) * 100)),
        );
        setItems((x) => [...x, item]);
        onChange();
      } catch (e) {
        toast.error(`${file.name}: ${e instanceof ApiError ? e.message : tr('не загрузилось')}`);
      }
    }
    setProgress(null);
  };

  const remove = async (key: string) => {
    setItems((x) => x.filter((m) => m.key !== key));
    onChange();
    await api(`/lessons/${lessonId}/feedback/media?key=${encodeURIComponent(key)}`, { method: 'DELETE' }).catch(() => toast.error(tr('Не удалось удалить')));
  };

  return (
    <div className="mt-5">
      <h3 className="mb-2 text-[13px] font-bold uppercase tracking-wide text-fg-subtle">{tr('Фото и видео с урока')}</h3>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
        {items.map((m) => (
          <div key={m.key} className="group relative aspect-square overflow-hidden rounded-xl bg-surface-2">
            {m.kind === 'image' ? (
              <img src={m.url} alt={m.name} loading="lazy" className="size-full object-cover" />
            ) : (
              <div className="grid size-full place-items-center text-fg-muted">
                <PlayCircle className="size-8" />
                <span className="absolute inset-x-1 bottom-1 truncate text-center text-[10px]">{m.name}</span>
              </div>
            )}
            <button
              type="button"
              onClick={() => void remove(m.key)}
              aria-label={tr('Удалить {0}', m.name)}
              className="absolute right-1 top-1 grid size-8 place-items-center rounded-full bg-black/55 text-white opacity-100 backdrop-blur transition-opacity sm:opacity-0 sm:group-hover:opacity-100"
            >
              <Trash2 className="size-4" />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={progress !== null}
          className="grid aspect-square place-items-center rounded-xl border-2 border-dashed border-line-strong text-fg-subtle transition-colors hover:border-primary hover:text-primary disabled:opacity-60"
        >
          <span className="grid justify-items-center gap-1 text-[12px] font-semibold">
            {progress !== null ? <Loader2 className="size-6 animate-spin" /> : <ImagePlus className="size-6" />}
            {progress !== null ? `${progress}%` : tr('Добавить')}
          </span>
        </button>
      </div>
      {progress !== null && <Progress value={progress} className="mt-2" />}
      <input
        ref={input}
        type="file"
        accept="image/*,video/*"
        multiple
        hidden
        onChange={(e) => {
          void upload(e.target.files);
          e.target.value = '';
        }}
      />
    </div>
  );
}

function StudentNote({
  s,
  lessonId,
  skills,
  lessonSkillIds,
  save,
  onChange,
}: {
  s: WorkspaceStudent;
  lessonId: string;
  skills: Skill[];
  lessonSkillIds: string[];
  save: (body: object) => Promise<unknown>;
  onChange: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState(s.feedback?.text ?? '');
  const [skillIds, setSkillIds] = React.useState<string[]>(s.feedback?.skillIds ?? []);
  const auto = useAutosave<{ text: string; skillIds: string[] }>(React.useCallback((v) => save({ students: [{ studentId: s.id, ...v }] }), [save, s.id]));
  const push = (p: Partial<{ text: string; skillIds: string[] }>) => {
    const next = { text: p.text ?? text, skillIds: p.skillIds ?? skillIds };
    if (p.text !== undefined) setText(p.text);
    if (p.skillIds) setSkillIds(p.skillIds);
    auto.push(next);
    onChange();
  };
  const status = s.attendance?.status;
  const filled = !!text.trim() || skillIds.length > 0;
  const lessonSkills = skills.filter((x) => lessonSkillIds.includes(x.id));

  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2/50 sm:px-5"
      >
        <Avatar name={s.fullName} size={36} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{s.fullName}</div>
          <div className="truncate text-[13px] text-fg-subtle">{filled ? text.trim() || tr('{0} навык(а)', skillIds.length) : tr('Без заметки')}</div>
        </div>
        {status && (
          <Badge size="sm" tone={ATTENDANCE[status].tone}>
            {ATTENDANCE[status].short}
          </Badge>
        )}
        {filled && <Check className="size-4 text-success" aria-label={tr('Есть заметка')} />}
        <ChevronDown className={cn('size-4 text-fg-subtle transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="grid gap-3 px-4 pb-4 sm:px-5 animate-rise">
          <Textarea
            value={text}
            onChange={(e) => push({ text: e.target.value })}
            onBlur={() => void auto.flush()}
            placeholder={tr('Как {0} поработал(а) сегодня?', s.fullName.split(' ')[0])}
            maxLength={3000}
            className="min-h-20"
          />
          <SkillChips
            skills={lessonSkills.length ? lessonSkills : skills.slice(0, 6)}
            more={skills.filter((x) => !lessonSkills.includes(x))}
            value={skillIds}
            onChange={(v) => push({ skillIds: v })}
          />
          <div className="flex flex-wrap items-center gap-2">
            <AiPolishButton lessonId={lessonId} studentId={s.id} skillIds={skillIds} text={text} onResult={(t) => push({ text: t })} />
            <SaveIndicator state={auto.state} />
          </div>
        </div>
      )}
    </li>
  );
}
