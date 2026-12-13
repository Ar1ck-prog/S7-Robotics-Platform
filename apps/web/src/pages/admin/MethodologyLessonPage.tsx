import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  ArrowDown,
  ArrowUp,
  Eye,
  Gamepad2,
  GripVertical,
  MonitorPlay,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Replace,
  Save,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import * as React from 'react';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import { AiLessonStudio } from '@/components/ai/AiLessonStudio';
import { ProtectedViewer } from '@/components/methodology/ProtectedViewer';
import { QuizPlayer } from '@/components/methodology/QuizPlayer';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, PageHeader } from '@/components/ui/data';
import { Field, Input, Switch, Textarea } from '@/components/ui/form';
import { ConfirmDialog, Dialog, DialogContent, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/overlay';
import { Badge, Card, CardBody, CardHeader, Progress, Skeleton } from '@/components/ui/surface';
import { api, download, uploadWithProgress } from '@/lib/api';
import { fileSize, MATERIAL_STATUS, type Material, type MethodologyLessonFull, type PlanStage, type QuizQuestion, type Skill } from '@/lib/domain';
import { cn } from '@/lib/utils';
import { kindIcon } from './ProgramPage';
import { tr } from '@/lib/i18n';

interface Draft {
  topic: string;
  goals: string;
  skillIds: string[];
  plan: PlanStage[];
  equipment: string;
  parentSummary: string;
  homework: string;
  isHidden: boolean;
  quiz: QuizQuestion[];
}

const toDraft = (l: MethodologyLessonFull): Draft => ({
  topic: l.topic,
  goals: l.goals ?? '',
  skillIds: l.skillIds,
  plan: l.plan,
  equipment: l.equipment ?? '',
  parentSummary: l.parentSummary ?? '',
  homework: l.homework ?? '',
  isHidden: !!l.isHidden,
  quiz: l.quiz ?? [],
});

export default function MethodologyLessonPage() {
  const { lessonId = '' } = useParams();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['mlesson', lessonId],
    queryFn: () => api<MethodologyLessonFull>(`/methodology/lessons/${lessonId}`),
    refetchInterval: (query) => (query.state.data?.materials.some((m) => m.status === 'pending' || m.status === 'processing') ? 3000 : false),
  });
  const skills = useQuery({ queryKey: ['skills'], queryFn: () => api<Skill[]>('/skills'), staleTime: 60_000 });
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const [preview, setPreview] = React.useState<Material | null>(null);

  React.useEffect(() => {
    if (q.data) setDraft(toDraft(q.data));
    // reset only when navigating to another lesson
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data?.id]);

  const dirty = !!(q.data && draft && JSON.stringify(toDraft(q.data)) !== JSON.stringify(draft));
  const save = useMutation({
    mutationFn: () =>
      api<MethodologyLessonFull>(`/methodology/lessons/${lessonId}`, {
        method: 'PATCH',
        body: {
          ...draft,
          goals: draft!.goals || null,
          equipment: draft!.equipment || null,
          parentSummary: draft!.parentSummary || null,
          homework: draft!.homework || null,
          quiz: cleanQuiz(draft!.quiz),
        },
      }),
    onSuccess: (l) => {
      qc.setQueryData(['mlesson', lessonId], l);
      qc.invalidateQueries({ queryKey: ['program', l.programId] });
      setDraft(toDraft(l));
      toast.success(tr('Урок сохранён'));
    },
  });

  if (q.isLoading || !draft) return <Skeleton className="h-96 rounded-2xl" />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const l = q.data;
  const totalMin = draft.plan.reduce((s, p) => s + (p.minutes || 0), 0);
  const isPlaceholder = (!l.topic.trim() || /^Урок \d+$/.test(l.topic.trim())) && !l.goals?.trim(); // i18n-ignore: stored default topic

  return (
    <>
      <PageHeader
        back={
          <Link to={`/admin/methodology/${l.programId}`} className="mb-2 inline-flex items-center gap-1 text-sm font-semibold text-fg-subtle hover:text-fg">
            <ArrowLeft className="size-4" /> {l.program.name}
          </Link>
        }
        title={
          <span className="flex items-center gap-3">
            <span className="tabular grid size-11 place-items-center rounded-xl bg-primary-soft text-lg text-primary-soft-fg">{l.number}</span>
            <span className="min-w-0 truncate">{draft.topic || tr('Урок {0}', l.number)}</span>
          </span>
        }
        actions={
          <>
            <Button variant="ghost" size="icon" disabled={!l.prev} asChild={!!l.prev} aria-label={tr('Предыдущий урок')}>
              {l.prev ? (
                <Link to={`/admin/methodology/lessons/${l.prev.id}`}>
                  <ChevronLeft />
                </Link>
              ) : (
                <ChevronLeft />
              )}
            </Button>
            <Button variant="ghost" size="icon" disabled={!l.next} asChild={!!l.next} aria-label={tr('Следующий урок')}>
              {l.next ? (
                <Link to={`/admin/methodology/lessons/${l.next.id}`}>
                  <ChevronRight />
                </Link>
              ) : (
                <ChevronRight />
              )}
            </Button>
            <Button disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>
              <Save /> {tr('Сохранить')}
            </Button>
          </>
        }
      />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-5">
          <AiLessonStudio
            lessonId={l.id}
            placeholder={isPlaceholder}
            dirty={dirty}
            onDraft={(d) =>
              setDraft({
                ...draft,
                topic: d.topic || draft.topic,
                goals: d.goals,
                plan: d.plan,
                equipment: d.equipment,
                parentSummary: d.parentSummary,
                homework: d.homework,
              })
            }
          />
          <Card>
            <CardHeader title={tr('Содержание урока')} description={tr('Это видит ментор вместе с материалами')} />
            <CardBody className="grid gap-4">
              <Field label={tr('Тема')} required>
                <Input value={draft.topic} onChange={(e) => setDraft({ ...draft, topic: e.target.value })} />
              </Field>
              <Field label={tr('Цели урока')}>
                <Textarea
                  rows={3}
                  value={draft.goals}
                  onChange={(e) => setDraft({ ...draft, goals: e.target.value })}
                  placeholder={tr('Что дети должны понять и уметь к концу урока')}
                />
              </Field>
              <Field label={tr('Навыки')}>
                <SkillPicker all={skills.data ?? []} value={draft.skillIds} onChange={(skillIds) => setDraft({ ...draft, skillIds })} />
              </Field>
              <Field label={tr('Оборудование')}>
                <Input
                  value={draft.equipment}
                  onChange={(e) => setDraft({ ...draft, equipment: e.target.value })}
                  placeholder={tr('Набор SPIKE Prime, ноутбук, поле для соревнований')}
                />
              </Field>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title={tr('План урока')}
              description={totalMin ? tr('Итого {0} мин', totalMin) : tr('Этапы с таймингом')}
              action={
                <Button size="sm" variant="ghost" onClick={() => setDraft({ ...draft, plan: [...draft.plan, { title: '', minutes: 10 }] })}>
                  <Plus /> {tr('Этап')}
                </Button>
              }
            />
            <CardBody className="grid gap-2">
              {draft.plan.map((s, i) => (
                <div key={i} className="grid grid-cols-[auto_1fr_90px_auto] items-start gap-2 rounded-xl border border-line bg-surface-2/40 p-2.5">
                  <span className="mt-2.5 text-fg-subtle">
                    <GripVertical className="size-4" />
                  </span>
                  <div className="grid gap-2">
                    <Input
                      aria-label={tr('Этап')}
                      placeholder={
                        [tr('Разминка'), tr('Новая тема'), tr('Сборка модели'), tr('Программирование'), tr('Испытания'), tr('Рефлексия')][i] ?? tr('Этап')
                      }
                      value={s.title}
                      onChange={(e) => setDraft({ ...draft, plan: draft.plan.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })}
                    />
                    <Textarea
                      rows={2}
                      aria-label={tr('Описание этапа')}
                      placeholder={tr('Что делает ментор и дети')}
                      value={s.description ?? ''}
                      onChange={(e) => setDraft({ ...draft, plan: draft.plan.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)) })}
                    />
                  </div>
                  <div className="relative">
                    <Input
                      aria-label={tr('Минут')}
                      type="number"
                      min={0}
                      max={360}
                      value={s.minutes}
                      onChange={(e) => setDraft({ ...draft, plan: draft.plan.map((x, j) => (j === i ? { ...x, minutes: Number(e.target.value) } : x)) })}
                      className="pr-9"
                    />
                    <span className="pointer-events-none absolute right-3 top-2.5 text-xs text-fg-subtle">{tr('мин')}</span>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={tr('Удалить этап')}
                    onClick={() => setDraft({ ...draft, plan: draft.plan.filter((_, j) => j !== i) })}
                  >
                    <X />
                  </Button>
                </div>
              ))}
              {!draft.plan.length && (
                <p className="py-4 text-center text-sm text-fg-subtle">{tr('Добавьте этапы урока — ментор увидит их как чек-лист с таймингом.')}</p>
              )}
            </CardBody>
          </Card>

          <QuizEditor quiz={draft.quiz} title={`${l.number}. ${draft.topic}`} onChange={(quiz) => setDraft({ ...draft, quiz })} />

          <Card>
            <CardHeader title={tr('Для родителей')} description={tr('Попадёт в отчёт после урока вместе с фидбэком ментора')} />
            <CardBody className="grid gap-4">
              <Field label={tr('Что делали на уроке')}>
                <Textarea
                  rows={3}
                  value={draft.parentSummary}
                  onChange={(e) => setDraft({ ...draft, parentSummary: e.target.value })}
                  placeholder={tr('Собрали вентилятор с моторчиком и узнали, как работает зубчатая передача.')}
                />
              </Field>
              <Field label={tr('Домашнее задание')}>
                <Textarea rows={2} value={draft.homework} onChange={(e) => setDraft({ ...draft, homework: e.target.value })} />
              </Field>
              <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-line p-3.5">
                <span>
                  <span className="block text-sm font-semibold">{tr('Скрыть от менторов')}</span>
                  <span className="block text-[13px] text-fg-subtle">{tr('Пока урок дорабатывается, ментор увидит «урок временно скрыт».')}</span>
                </span>
                <Switch checked={draft.isHidden} onCheckedChange={(v) => setDraft({ ...draft, isHidden: v })} aria-label={tr('Скрыть от менторов')} />
              </label>
            </CardBody>
          </Card>
        </div>

        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-5">
          <Materials lesson={l} onPreview={setPreview} />
          {preview && (
            <Card className="overflow-hidden">
              <CardHeader
                title={tr('Как видит ментор: {0}', preview.title)}
                action={
                  <Button variant="ghost" size="icon-sm" aria-label={tr('Закрыть предпросмотр')} onClick={() => setPreview(null)}>
                    <X />
                  </Button>
                }
              />
              <CardBody>
                <ProtectedViewer materialId={preview.id} kind={preview.kind} title={preview.title} />
              </CardBody>
            </Card>
          )}
        </div>
      </div>

      {dirty && (
        <div className="fixed inset-x-0 bottom-20 z-30 mx-auto flex w-fit items-center gap-3 rounded-2xl border border-line bg-elevated px-4 py-2.5 shadow-pop lg:bottom-6">
          <span className="text-sm font-semibold">{tr('Есть несохранённые изменения')}</span>
          <Button size="sm" variant="ghost" onClick={() => setDraft(toDraft(l))}>
            {tr('Отменить')}
          </Button>
          <Button size="sm" loading={save.isPending} onClick={() => save.mutate()}>
            {tr('Сохранить')}
          </Button>
        </div>
      )}
    </>
  );
}

/** Drops unfinished questions and empty facts before saving. */
const cleanQuiz = (quiz: QuizQuestion[]): QuizQuestion[] =>
  quiz
    .filter((q) => q.question.kk.trim() && q.question.ru.trim() && q.options.length >= 2 && q.options.every((o) => o.kk.trim() && o.ru.trim()))
    .map(({ fact, ...q }) => (fact && (fact.kk.trim() || fact.ru.trim()) ? { ...q, fact } : q));

const emptyQuestion = (): QuizQuestion => ({
  question: { kk: '', ru: '' },
  options: [
    { kk: '', ru: '' },
    { kk: '', ru: '' },
    { kk: '', ru: '' },
  ],
  correct: 0,
  fact: { kk: '', ru: '' },
});

/** Editor of the class quiz: question, 2–4 answers and a short fact, each in Kazakh and Russian. */
function QuizEditor({ quiz, title, onChange }: { quiz: QuizQuestion[]; title: string; onChange: (q: QuizQuestion[]) => void }) {
  const [preview, setPreview] = React.useState(false);
  const set = (i: number, q: QuizQuestion) => onChange(quiz.map((x, j) => (j === i ? q : x)));
  const move = (i: number, d: -1 | 1) => {
    const next = quiz.slice();
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };
  const ready = quiz.filter((q) => q.question.kk.trim() && q.question.ru.trim() && q.options.every((o) => o.kk.trim() && o.ru.trim()));
  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <Gamepad2 className="size-4 text-primary" /> {tr('Квиз урока')}
          </span>
        }
        description={quiz.length ? tr('{0} вопросов · ментор запускает квиз на проекторе', quiz.length) : tr('Вопросы на казахском и русском для игры всем классом')}
        action={
          <div className="flex gap-1.5">
            {ready.length > 0 && (
              <Button size="sm" variant="ghost" onClick={() => setPreview(true)}>
                <MonitorPlay /> {tr('Предпросмотр')}
              </Button>
            )}
            <Button size="sm" variant="ghost" disabled={quiz.length >= 20} onClick={() => onChange([...quiz, emptyQuestion()])}>
              <Plus /> {tr('Вопрос')}
            </Button>
          </div>
        }
      />
      <CardBody className="grid gap-3">
        {quiz.map((q, i) => (
          <div key={i} className="grid gap-3 rounded-xl border border-line bg-surface-2/40 p-3">
            <div className="flex items-center gap-2">
              <span className="tabular grid size-7 place-items-center rounded-full bg-primary-soft text-xs font-bold text-primary-soft-fg">{i + 1}</span>
              <span className="flex-1 text-sm font-semibold text-fg-subtle">{tr('Вопрос')}</span>
              <Button variant="ghost" size="icon-sm" disabled={i === 0} aria-label={tr('Выше')} onClick={() => move(i, -1)}>
                <ArrowUp />
              </Button>
              <Button variant="ghost" size="icon-sm" disabled={i === quiz.length - 1} aria-label={tr('Ниже')} onClick={() => move(i, 1)}>
                <ArrowDown />
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label={tr('Удалить вопрос')} onClick={() => onChange(quiz.filter((_, j) => j !== i))}>
                <Trash2 />
              </Button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Input placeholder="Сұрақ (қазақша)" aria-label={tr('Вопрос на казахском')} value={q.question.kk} onChange={(e) => set(i, { ...q, question: { ...q.question, kk: e.target.value } })} />
              <Input placeholder={tr('Вопрос на русском')} aria-label={tr('Вопрос на русском')} value={q.question.ru} onChange={(e) => set(i, { ...q, question: { ...q.question, ru: e.target.value } })} />
            </div>
            <div className="grid gap-2" role="radiogroup" aria-label={tr('Варианты ответа')}>
              {q.options.map((o, k) => (
                <div key={k} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_auto]">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={q.correct === k}
                    aria-label={tr('Правильный ответ')}
                    onClick={() => set(i, { ...q, correct: k })}
                    className={cn(
                      'grid size-8 place-items-center rounded-full border-2 text-xs font-bold transition-colors',
                      q.correct === k ? 'border-success bg-success text-white' : 'border-line-strong text-fg-subtle hover:border-success',
                    )}
                  >
                    {k + 1}
                  </button>
                  <Input placeholder="Жауап (қазақша)" aria-label={tr('Ответ на казахском')} value={o.kk} onChange={(e) => set(i, { ...q, options: q.options.map((x, j) => (j === k ? { ...x, kk: e.target.value } : x)) })} />
                  <Input
                    className="col-start-2 sm:col-start-auto"
                    placeholder={tr('Ответ на русском')}
                    aria-label={tr('Ответ на русском')}
                    value={o.ru}
                    onChange={(e) => set(i, { ...q, options: q.options.map((x, j) => (j === k ? { ...x, ru: e.target.value } : x)) })}
                  />
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="col-start-3 row-start-1 sm:col-start-auto sm:row-start-auto"
                    disabled={q.options.length <= 2}
                    aria-label={tr('Удалить ответ')}
                    onClick={() =>
                      set(i, {
                        ...q,
                        options: q.options.filter((_, j) => j !== k),
                        correct: q.correct === k ? 0 : q.correct > k ? q.correct - 1 : q.correct,
                      })
                    }
                  >
                    <X />
                  </Button>
                </div>
              ))}
              {q.options.length < 4 && (
                <Button size="sm" variant="ghost" className="justify-self-start" onClick={() => set(i, { ...q, options: [...q.options, { kk: '', ru: '' }] })}>
                  <Plus /> {tr('Вариант ответа')}
                </Button>
              )}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Textarea
                rows={2}
                placeholder="Қысқа факт (қазақша)"
                aria-label={tr('Факт на казахском')}
                value={q.fact?.kk ?? ''}
                onChange={(e) => set(i, { ...q, fact: { kk: e.target.value, ru: q.fact?.ru ?? '' } })}
              />
              <Textarea
                rows={2}
                placeholder={tr('Короткий факт после ответа (по-русски)')}
                aria-label={tr('Факт на русском')}
                value={q.fact?.ru ?? ''}
                onChange={(e) => set(i, { ...q, fact: { kk: q.fact?.kk ?? '', ru: e.target.value } })}
              />
            </div>
          </div>
        ))}
        {!quiz.length && (
          <p className="py-4 text-center text-sm text-fg-subtle">
            {tr('Квиза пока нет. Добавьте вопросы или загрузите готовые квизы WeDo на странице программы.')}
          </p>
        )}
        {quiz.length > 0 && ready.length < quiz.length && (
          <p className="text-[13px] text-warning">{tr('Заполните вопрос и все ответы на обоих языках, иначе вопрос не сохранится.')}</p>
        )}
      </CardBody>
      {preview && <QuizPlayer quiz={ready} title={title} onClose={() => setPreview(false)} />}
    </Card>
  );
}

function SkillPicker({ all, value, onChange }: { all: Skill[]; value: string[]; onChange: (v: string[]) => void }) {
  const qc = useQueryClient();
  const [name, setName] = React.useState('');
  const add = useMutation({
    mutationFn: () => api<Skill>('/skills', { method: 'POST', body: { name } }),
    onSuccess: (s) => {
      qc.invalidateQueries({ queryKey: ['skills'] });
      onChange([...value, s.id]);
      setName('');
    },
  });
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-1.5">
        {all.map((s) => {
          const on = value.includes(s.id);
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? value.filter((x) => x !== s.id) : [...value, s.id])}
              className={cn(
                'rounded-full border px-3 py-1 text-[13px] font-semibold transition-colors',
                on ? 'border-transparent bg-primary text-primary-fg' : 'border-line-strong text-fg-muted hover:bg-surface-2',
              )}
            >
              {s.name}
            </button>
          );
        })}
      </div>
      <div className="flex gap-2">
        <Input
          className="max-w-xs"
          placeholder={tr('Новый навык')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && name.trim().length > 1 && add.mutate()}
        />
        <Button variant="secondary" disabled={name.trim().length < 2} loading={add.isPending} onClick={() => add.mutate()}>
          <Plus /> {tr('Добавить')}
        </Button>
      </div>
    </div>
  );
}

function Materials({ lesson, onPreview }: { lesson: MethodologyLessonFull; onPreview: (m: Material) => void }) {
  const qc = useQueryClient();
  const input = React.useRef<HTMLInputElement>(null);
  const [replaceId, setReplaceId] = React.useState<string | null>(null);
  const [progress, setProgress] = React.useState<number | null>(null);
  const [remove, setRemove] = React.useState<Material | null>(null);
  const [rename, setRename] = React.useState<Material | null>(null);
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['mlesson', lesson.id] });
    qc.invalidateQueries({ queryKey: ['program', lesson.programId] });
  };

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    try {
      for (const [i, f] of Array.from(files).entries()) {
        const form = new FormData();
        form.append('file', f, f.name);
        if (replaceId && i === 0) form.append('replaceId', replaceId);
        setProgress(0);
        await uploadWithProgress(`/methodology/lessons/${lesson.id}/materials`, form, setProgress);
      }
      toast.success(replaceId ? tr('Новая версия загружена') : tr('Файлы загружены, идёт обработка'));
      invalidate();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setProgress(null);
      setReplaceId(null);
    }
  };

  const del = useMutation({
    mutationFn: (id: string) => api(`/materials/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      invalidate();
      setRemove(null);
      toast.success(tr('Материал удалён'));
    },
  });
  const retry = useMutation({ mutationFn: (id: string) => api(`/materials/${id}/retry`, { method: 'POST' }), onSuccess: invalidate });

  return (
    <Card>
      <CardHeader
        title={tr('Материалы')}
        description={tr('Презентации, документы, видео. Ментор видит их только в защищённом просмотре.')}
        action={
          <Button size="sm" onClick={() => input.current?.click()} loading={progress !== null}>
            <UploadCloud /> {tr('Загрузить')}
          </Button>
        }
      />
      <input
        ref={input}
        type="file"
        multiple={!replaceId}
        hidden
        onChange={(e) => {
          void upload(e.target.files);
          e.target.value = '';
        }}
      />
      <CardBody className="grid grid-cols-[minmax(0,1fr)] gap-2">
        {progress !== null && <Progress value={progress} />}
        {lesson.materials.map((m) => (
          <div key={m.id} className="flex items-center gap-3 rounded-xl border border-line p-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-fg-muted [&_svg]:size-5">{kindIcon(m.kind)}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold">{m.title}</div>
              <div className="flex flex-wrap items-center gap-x-2 text-xs text-fg-subtle">
                <Badge size="sm" tone={MATERIAL_STATUS[m.status].tone}>
                  {MATERIAL_STATUS[m.status].label}
                </Badge>
                {m.pages > 0 && (
                  <span>
                    {m.pages} {tr('стр.')}
                  </span>
                )}
                <span>{fileSize(m.size)}</span>
                {m.version > 1 && (
                  <span>
                    {tr('версия')} {m.version}
                  </span>
                )}
              </div>
              {m.error && <div className="mt-1 text-xs text-danger">{m.error}</div>}
            </div>
            {m.status === 'ready' && (
              <Button variant="soft" size="icon-sm" aria-label={tr('Предпросмотр')} onClick={() => onPreview(m)}>
                <Eye />
              </Button>
            )}
            <Menu>
              <MenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label={tr('Действия')}>
                  <MoreHorizontal />
                </Button>
              </MenuTrigger>
              <MenuContent>
                <MenuItem onSelect={() => setRename(m)}>{tr('Переименовать')}</MenuItem>
                <MenuItem
                  onSelect={() => {
                    setReplaceId(m.id);
                    setTimeout(() => input.current?.click(), 50);
                  }}
                >
                  <Replace /> {tr('Загрузить новую версию')}
                </MenuItem>
                <MenuItem onSelect={() => download(`/materials/${m.id}/original`, m.originalName)}>
                  <Download /> {tr('Скачать оригинал')}
                </MenuItem>
                {m.status === 'failed' && (
                  <MenuItem onSelect={() => retry.mutate(m.id)}>
                    <RefreshCw /> {tr('Обработать заново')}
                  </MenuItem>
                )}
                <MenuSeparator />
                <MenuItem danger onSelect={() => setRemove(m)}>
                  <Trash2 /> {tr('Удалить')}
                </MenuItem>
              </MenuContent>
            </Menu>
          </div>
        ))}
        {!lesson.materials.length && progress === null && (
          <EmptyState compact icon={<UploadCloud />} title={tr('Материалов нет')} description={tr('Загрузите презентацию или видео к уроку.')} />
        )}
        {lesson.history.length > 0 && (
          <details className="mt-1 text-xs text-fg-subtle">
            <summary className="cursor-pointer select-none font-semibold">
              {tr('Прошлые версии ·')} {lesson.history.length}
            </summary>
            <ul className="mt-2 grid gap-1">
              {lesson.history.map((h) => (
                <li key={h.id} className="flex items-center justify-between gap-2">
                  <span className="truncate">
                    v{h.version} · {h.originalName}
                  </span>
                  <button
                    type="button"
                    className="font-semibold text-primary hover:underline"
                    onClick={() => download(`/materials/${h.id}/original`, h.originalName)}
                  >
                    {tr('скачать')}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </CardBody>
      <ConfirmDialog
        open={!!remove}
        onOpenChange={(o) => !o && setRemove(null)}
        title={tr('Удалить «{0}»?', remove?.title)}
        description={tr('Ментор перестанет видеть этот материал. История просмотров сохранится.')}
        tone="danger"
        confirmText={tr('Удалить')}
        loading={del.isPending}
        onConfirm={() => remove && del.mutate(remove.id)}
      />
      <RenameDialog material={rename} onClose={() => setRename(null)} onSaved={invalidate} />
    </Card>
  );
}

function RenameDialog({ material, onClose, onSaved }: { material: Material | null; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = React.useState('');
  React.useEffect(() => setTitle(material?.title ?? ''), [material]);
  const m = useMutation({
    mutationFn: () => api(`/materials/${material!.id}`, { method: 'PATCH', body: { title } }),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  return (
    <Dialog open={!!material} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        size="sm"
        title={tr('Название материала')}
        footer={
          <Button disabled={!title.trim()} loading={m.isPending} onClick={() => m.mutate()}>
            {tr('Сохранить')}
          </Button>
        }
      >
        <Input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
      </DialogContent>
    </Dialog>
  );
}
