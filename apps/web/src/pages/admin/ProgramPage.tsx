import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, FileText, Film, Gamepad2, Image as ImageIcon, Layers, Loader2, Plus, Search, Trash2, UploadCloud, XCircle } from 'lucide-react';
import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { AiProgramOutline } from '@/components/ai/AiProgramOutline';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, PageHeader, StatTile } from '@/components/ui/data';
import { Checkbox, Field, Input, Label, NativeSelect, SearchInput, Switch } from '@/components/ui/form';
import { ConfirmDialog, Dialog, DialogContent } from '@/components/ui/overlay';
import { Badge, Card, Progress, Skeleton } from '@/components/ui/surface';
import { api, uploadWithProgress } from '@/lib/api';
import { fileSize, lessonNumberFromName, type Material, type ProgramDetails } from '@/lib/domain';
import { plural } from '@/lib/format';
import { useGroups, usePrograms } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

export const kindIcon = (k: Material['kind']) => (k === 'video' ? <Film /> : k === 'image' ? <ImageIcon /> : <FileText />);

export default function ProgramPage() {
  const { programId = '' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['program', programId],
    queryFn: () => api<ProgramDetails>(`/programs/${programId}`),
    // keep polling while files are being converted
    refetchInterval: (query) =>
      query.state.data?.lessons.some((l) => l.materials.some((m) => m.status === 'pending' || m.status === 'processing')) ? 4000 : false,
  });
  const [search, setSearch] = React.useState('');
  const [bulk, setBulk] = React.useState<File[]>([]);
  const [assign, setAssign] = React.useState(false);
  const [quizImport, setQuizImport] = React.useState(false);
  const [docImport, setDocImport] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [dragOver, setDragOver] = React.useState(false);
  const fileInput = React.useRef<HTMLInputElement>(null);

  const addLesson = useMutation({
    mutationFn: () => api<{ id: string; number: number }>(`/programs/${programId}/lessons`, { method: 'POST', body: {} }),
    onSuccess: (l) => {
      qc.invalidateQueries({ queryKey: ['program', programId] });
      navigate(`/admin/methodology/lessons/${l.id}`);
    },
  });
  const [moveTo, setMoveTo] = React.useState('');
  const programs = usePrograms();
  const weekly = useMutation({
    mutationFn: (weeklyRelease: boolean) => api(`/programs/${programId}`, { method: 'PATCH', body: { weeklyRelease } }),
    onSuccess: () => q.refetch(),
    onError: (e) => toast.error((e as Error).message),
  });
  const remove = useMutation({
    mutationFn: () =>
      api(
        `/programs/${programId}` +
          (q.data?.groups.length ? (moveTo ? `?moveGroupsTo=${moveTo}` : '?detachGroups=true') : ''),
        { method: 'DELETE' },
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['programs'] });
      toast.success(tr('Программа удалена'));
      navigate('/admin/methodology');
    },
  });

  if (q.isLoading) return <Skeleton className="h-80 rounded-2xl" />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const p = q.data;
  const all = p.lessons.flatMap((l) => l.materials);
  const withMaterials = p.lessons.filter((l) => l.materials.length).length;
  const lessons = p.lessons.filter((l) => !search || `${l.number} ${l.topic}`.toLowerCase().includes(search.toLowerCase()));

  const onFiles = (files: FileList | File[] | null) => {
    if (!files?.length) return;
    setBulk(Array.from(files));
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        onFiles(e.dataTransfer.files);
      }}
    >
      <PageHeader
        back={
          <Link to="/admin/methodology" className="mb-2 inline-flex items-center gap-1 text-sm font-semibold text-fg-subtle hover:text-fg">
            <ArrowLeft className="size-4" /> {tr('Методика')}
          </Link>
        }
        title={p.name}
        description={p.course ? tr('Курс {0}', p.course.name) : tr('Программа без курса')}
        actions={
          <>
            <AiProgramOutline programId={p.id} lessons={p.lessons} />
            <Button variant="secondary" onClick={() => setDocImport(true)}>
              <FileText /> {tr('Методика из Word')}
            </Button>
            <Button variant="secondary" onClick={() => setQuizImport(true)}>
              <Gamepad2 /> {tr('Квизы WeDo')}
            </Button>
            <Button variant="secondary" onClick={() => setAssign(true)}>
              <Layers /> {tr('Группы')}
            </Button>
            <Button onClick={() => fileInput.current?.click()}>
              <UploadCloud /> {tr('Загрузить файлы')}
            </Button>
            <input ref={fileInput} type="file" multiple hidden onChange={(e) => (onFiles(e.target.files), (e.target.value = ''))} />
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label={tr('Уроков')}
          value={p.lessons.length}
          hint={tr('с квизом: {0}', p.lessons.filter((l) => l.quiz?.length).length)}
          icon={<Layers />}
        />
        <StatTile label={tr('С материалами')} value={`${withMaterials}/${p.lessons.length}`} tone="success" icon={<CheckCircle2 />} />
        <StatTile
          label={tr('Файлов')}
          value={all.length}
          hint={
            all.some((m) => m.status !== 'ready')
              ? tr('в обработке: {0}', all.filter((m) => m.status === 'pending' || m.status === 'processing').length)
              : tr('все готовы')
          }
          icon={<FileText />}
          tone="neutral"
        />
        <StatTile
          label={tr('Группы')}
          value={p.groups.length}
          hint={p.groups.length ? p.groups.map((g) => g.name).join(', ') : tr('не назначена')}
          icon={<Layers />}
          tone={p.groups.length ? 'brand' : 'warning'}
        />
      </div>

      <Card className="mb-5 flex items-center gap-4 p-4">
        <label htmlFor="weekly-release" className="min-w-0 flex-1 cursor-pointer">
          <span className="block font-bold">{tr('Один урок в неделю')}</span>
          <span className="block text-sm text-fg-subtle">
            {tr('Следующий урок открывается ментору в субботу в 8:00 и доступен всю неделю. Выключено — методика открывается перед занятием.')}
          </span>
        </label>
        <Switch id="weekly-release" checked={weekly.isPending ? weekly.variables : p.weeklyRelease} disabled={weekly.isPending} onCheckedChange={(v) => weekly.mutate(v)} />
      </Card>

      <button
        type="button"
        onClick={() => fileInput.current?.click()}
        className={cn(
          'mb-5 flex w-full items-center gap-4 rounded-2xl border-2 border-dashed p-5 text-left transition-colors',
          dragOver ? 'border-brand-500 bg-primary-soft' : 'border-line-strong bg-surface hover:border-brand-500/60 hover:bg-surface-2/50',
        )}
      >
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary-soft-fg">
          <UploadCloud className="size-6" />
        </span>
        <span>
          <span className="block font-bold">{tr('Перетащите сюда файлы всей программы')}</span>
          <span className="block text-sm text-fg-subtle">
            {tr('Номер урока берётся из названия: «05 Механизмы.pptx», «Урок 12.pdf», «lesson_096.mp4». PowerPoint, PDF, Word, картинки и видео.')}
          </span>
        </span>
      </button>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
          <SearchInput className="sm:max-w-xs" placeholder={tr('Номер или тема урока')} value={search} onChange={(e) => setSearch(e.target.value)} />
          <Button variant="ghost" size="sm" className="ml-auto" loading={addLesson.isPending} onClick={() => addLesson.mutate()}>
            <Plus /> {tr('Урок')}
          </Button>
        </div>
        {!lessons.length ? (
          <EmptyState icon={<Search />} title={search ? tr('Ничего не нашли') : tr('Уроков нет')} />
        ) : (
          <ul className="divide-y divide-line">
            {lessons.map((l) => {
              const used = p.groups.filter((g) => g.nextNumber === l.number);
              return (
                <li key={l.id}>
                  <Link to={`/admin/methodology/lessons/${l.id}`} className="flex items-center gap-4 px-4 py-3 hover:bg-surface-2/60">
                    <span
                      className={cn(
                        'tabular grid size-10 shrink-0 place-items-center rounded-xl text-sm font-extrabold',
                        l.materials.length ? 'bg-primary-soft text-primary-soft-fg' : 'bg-surface-2 text-fg-subtle',
                      )}
                    >
                      {l.number}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className={cn('truncate font-semibold', /^Урок \d+$/.test(l.topic) && 'text-fg-subtle')}>{l.topic}</div>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {l.materials.map((m) => (
                          <span
                            key={m.id}
                            className="inline-flex max-w-56 items-center gap-1 rounded-md bg-surface-2 px-1.5 py-0.5 text-[11px] font-semibold text-fg-muted [&_svg]:size-3"
                          >
                            {kindIcon(m.kind)}
                            <span className="truncate">{m.title}</span>
                            {m.status !== 'ready' && (
                              <span className={cn('ml-0.5', m.status === 'failed' ? 'text-danger' : 'text-primary')}>
                                {m.status === 'failed' ? '!' : <Loader2 className="inline size-3 animate-spin" />}
                              </span>
                            )}
                          </span>
                        ))}
                        {!l.materials.length && <span className="text-[11px] text-fg-subtle">{tr('нет материалов')}</span>}
                      </div>
                    </div>
                    {used.map((g) => (
                      <Badge key={g.id} size="sm" tone="brand" className="hidden md:inline-flex">
                        {tr('следующий у «')}
                        {g.name}»
                      </Badge>
                    ))}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <div className="mt-6 flex justify-end">
        <Button variant="ghost" className="text-danger" onClick={() => setConfirmDelete(true)}>
          <Trash2 /> {tr('Удалить программу')}
        </Button>
      </div>

      <BulkUploadDialog program={p} files={bulk} onClose={() => setBulk([])} />
      <AssignDialog program={p} open={assign} onOpenChange={setAssign} />
      <MethodologyImportDialog programId={p.id} open={docImport} onOpenChange={setDocImport} />
      <QuizImportDialog programId={p.id} withQuiz={p.lessons.filter((l) => l.quiz?.length).length} open={quizImport} onOpenChange={setQuizImport} />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={tr('Удалить программу?')}
        description={
          p.groups.length ? (
            <span className="grid gap-3">
              <span>{tr('Программу используют группы: {0}. Куда их перевести?', p.groups.map((g) => g.name).join(', '))}</span>
              <NativeSelect value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
                <option value="">{tr('Оставить группы без программы')}</option>
                {(programs.data ?? [])
                  .filter((x) => x.id !== p.id)
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
              </NativeSelect>
              <span>{tr('Уроки, квизы и файлы программы останутся в архиве.')}</span>
            </span>
          ) : (
            tr('Уроки, квизы и файлы программы останутся в архиве.')
          )
        }
        tone="danger"
        confirmText={tr('Удалить')}
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </div>
  );
}

/** Fills the lessons (topic, goals, timed plan, preparation, parents' text) and the program description from a methodology .docx. */
function MethodologyImportDialog({ programId, open, onOpenChange }: { programId: string; open: boolean; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient();
  const [file, setFile] = React.useState<File | null>(null);
  const [force, setForce] = React.useState(false);
  const [progress, setProgress] = React.useState<number | null>(null);
  const input = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (open) {
      setFile(null);
      setProgress(null);
    }
  }, [open]);
  const start = async () => {
    if (!file) return void toast.error(tr('Выберите файл .docx'));
    const form = new FormData();
    form.append('file', file, file.name);
    setProgress(0);
    try {
      const r = await uploadWithProgress<{ total: number; created: number; updated: number; kept: number }>(
        `/programs/${programId}/import-methodology?force=${force}`,
        form,
        setProgress,
      );
      qc.invalidateQueries({ queryKey: ['program', programId] });
      qc.invalidateQueries({ queryKey: ['programs'] });
      toast.success(tr('Методика загружена: обновлено {0}, новых {1}, оставлено как было {2}', r.updated, r.created, r.kept));
      onOpenChange(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setProgress(null);
    }
  };
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={tr('Загрузить методику из Word')}
      description={
        <span className="grid gap-3">
          <span>
            {tr(
              'Файл .docx с карточками «1-сабақ. …» или «Урок 1. …». В каждый урок лягут тема, цель, план по минутам с историей, опытом и миссиями, подготовка и текст для родителей. Советы учителям из начала файла станут описанием программы. Квизы и файлы уроков не трогаются.',
            )}
          </span>
          <input ref={input} type="file" accept=".docx" hidden onChange={(e) => (setFile(e.target.files?.[0] ?? null), (e.target.value = ''))} />
          <Button type="button" variant="secondary" onClick={() => input.current?.click()}>
            <UploadCloud /> {file ? file.name : tr('Выбрать файл .docx')}
          </Button>
          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-fg">
            <Checkbox checked={force} onCheckedChange={(v) => setForce(v === true)} />
            {tr('Заменить и уроки, которые уже правили вручную')}
          </label>
          {progress !== null && <span className="text-sm text-fg-muted">{tr('Загрузка {0}%', progress)}</span>}
        </span>
      }
      confirmText={tr('Загрузить')}
      loading={progress !== null}
      onConfirm={() => void start()}
    />
  );
}

/** Fills lesson quizzes from the built-in LEGO WeDo 2.0 set (kk/ru) by lesson number. */
function QuizImportDialog({ programId, withQuiz, open, onOpenChange }: { programId: string; withQuiz: number; open: boolean; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient();
  const [overwrite, setOverwrite] = React.useState(false);
  const run = useMutation({
    mutationFn: () => api<{ filled: number; skipped: number; total: number }>(`/programs/${programId}/quizzes/wedo`, { method: 'POST', body: { overwrite } }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['program', programId] });
      toast.success(tr('Квизы загружены: {0} уроков, пропущено {1}', r.filled, r.skipped));
      onOpenChange(false);
    },
  });
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={tr('Загрузить квизы WeDo?')}
      description={
        <span className="grid gap-3">
          <span>
            {tr(
              'Готовые квизы курса LEGO WeDo 2.0 на казахском и русском лягут в уроки по номеру: 84 урока по 4 вопроса, на турнирах сборный квиз из уроков модуля. Потом любой вопрос можно поправить в уроке.',
            )}
          </span>
          {withQuiz > 0 && (
            <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-fg">
              <Checkbox checked={overwrite} onCheckedChange={(v) => setOverwrite(v === true)} />
              {tr('Заменить уже заполненные квизы ({0})', withQuiz)}
            </label>
          )}
        </span>
      }
      confirmText={tr('Загрузить')}
      loading={run.isPending}
      onConfirm={() => run.mutate()}
    />
  );
}

function BulkUploadDialog({ program, files, onClose }: { program: ProgramDetails; files: File[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [progress, setProgress] = React.useState<number | null>(null);
  const [result, setResult] = React.useState<{ results: { file: string; lessonNumber: number | null; ok: boolean; error?: string }[] } | null>(null);
  React.useEffect(() => {
    if (files.length) {
      setResult(null);
      setProgress(null);
    }
  }, [files]);
  const mapped = files.map((f) => ({ file: f, n: lessonNumberFromName(f.name) })).sort((a, b) => (a.n ?? 999) - (b.n ?? 999));
  const ok = mapped.filter((m) => m.n);
  const missing = mapped.filter((m) => !m.n);
  const total = files.reduce((s, f) => s + f.size, 0);
  const existing = new Set(program.lessons.map((l) => l.number));

  const start = async () => {
    const form = new FormData();
    ok.forEach((m) => form.append('files', m.file, m.file.name));
    setProgress(0);
    try {
      const r = await uploadWithProgress<{
        results: { file: string; lessonNumber: number | null; ok: boolean; error?: string }[];
        uploaded: number;
        failed: number;
      }>(`/programs/${program.id}/bulk-upload`, form, setProgress);
      setResult(r);
      qc.invalidateQueries({ queryKey: ['program', program.id] });
      qc.invalidateQueries({ queryKey: ['programs'] });
      toast.success(tr('Загружено файлов: {0}. Обработка идёт в фоне.', r.uploaded));
    } catch (e) {
      toast.error((e as Error).message);
      setProgress(null);
    }
  };

  return (
    <Dialog open={files.length > 0} onOpenChange={(o) => !o && progress === null && onClose()}>
      <DialogContent
        size="lg"
        title={result ? tr('Готово') : tr('Загрузка материалов')}
        description={
          result
            ? tr('Файлы загружены и разложены по урокам. Конвертация займёт немного времени.')
            : tr('{0} {1}, {2}. Проверьте, к каким урокам они попадут.', files.length, plural(files.length, ['файл', 'файла', 'файлов']), fileSize(total))
        }
        footer={
          result ? (
            <Button onClick={onClose}>{tr('Закрыть')}</Button>
          ) : (
            <>
              <Button variant="secondary" disabled={progress !== null} onClick={onClose}>
                {tr('Отмена')}
              </Button>
              <Button disabled={!ok.length} loading={progress !== null} onClick={start}>
                <UploadCloud /> {tr('Загрузить')} {ok.length}
              </Button>
            </>
          )
        }
      >
        {progress !== null && !result && (
          <div className="mb-4">
            <div className="mb-1.5 flex justify-between text-xs font-semibold">
              <span>{progress < 100 ? tr('Отправка на сервер…') : tr('Раскладываем по урокам…')}</span>
              <span className="tabular">{progress}%</span>
            </div>
            <Progress value={progress} />
          </div>
        )}
        <ul className="grid max-h-[50vh] gap-1.5 overflow-y-auto">
          {(result
            ? result.results.map((r) => ({ key: r.file, name: r.file, n: r.lessonNumber, ok: r.ok, error: r.error }))
            : mapped.map((m) => ({
                key: m.file.name + m.file.size,
                name: m.file.name,
                n: m.n,
                ok: !!m.n,
                error: m.n ? undefined : tr('нет номера урока в названии'),
              }))
          ).map((r) => (
            <li
              key={r.key}
              className={cn('flex items-center gap-3 rounded-xl border px-3 py-2 text-sm', r.ok ? 'border-line' : 'border-danger/30 bg-danger-soft/40')}
            >
              {r.ok ? <CheckCircle2 className="size-4 shrink-0 text-success" /> : <XCircle className="size-4 shrink-0 text-danger" />}
              <span className="min-w-0 flex-1 truncate">{r.name}</span>
              {r.n ? (
                <Badge size="sm" tone={existing.has(r.n) ? 'brand' : 'warning'}>
                  {tr('урок №')}
                  {r.n}
                  {!existing.has(r.n) && !result ? tr(' (новый)') : ''}
                </Badge>
              ) : null}
              {r.error && <span className="text-xs text-danger">{r.error}</span>}
            </li>
          ))}
        </ul>
        {!result && missing.length > 0 && (
          <p className="mt-3 text-[13px] text-fg-subtle">{tr('Файлы без номера пропустим — переименуйте их или загрузите в нужный урок вручную.')}</p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function AssignDialog({ program, open, onOpenChange }: { program: ProgramDetails; open: boolean; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient();
  const groups = useGroups();
  const [selected, setSelected] = React.useState<string[]>([]);
  const [start, setStart] = React.useState(1);
  React.useEffect(() => {
    if (open) setSelected(program.groups.map((g) => g.id));
  }, [open, program.groups]);
  const items = (groups.data?.items ?? []).filter((g) => g.status !== 'archived');
  const added = selected.filter((id) => !program.groups.some((g) => g.id === id));
  const removed = program.groups.filter((g) => !selected.includes(g.id)).map((g) => g.id);
  const m = useMutation({
    mutationFn: async () => {
      if (removed.length) await api(`/programs/${program.id}/detach`, { method: 'POST', body: { groupIds: removed } });
      if (added.length) await api(`/programs/${program.id}/assign`, { method: 'POST', body: { groupIds: added, startNumber: start } });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['program', program.id] });
      qc.invalidateQueries({ queryKey: ['programs'] });
      qc.invalidateQueries({ queryKey: ['groups'] });
      qc.invalidateQueries({ queryKey: ['lessons'] });
      toast.success(added.length ? tr('Программа назначена. Номера уроков пересчитаны.') : tr('Группы убраны из программы.'));
      onOpenChange(false);
    },
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={tr('Группы, которые идут по программе')}
        description={tr('Каждое проведённое занятие группы получает следующий урок программы. Отменённые занятия номер не занимают.')}
        footer={
          <Button loading={m.isPending} disabled={!added.length && !removed.length} onClick={() => m.mutate()}>
            {tr('Сохранить')}
          </Button>
        }
      >
        <div className="grid gap-4">
          <ul className="grid max-h-72 gap-1 overflow-y-auto">
            {items.map((g) => {
              const already = program.groups.some((x) => x.id === g.id);
              const other = g.programId && g.programId !== program.id;
              return (
                <li key={g.id}>
                  <label className="flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2 hover:bg-surface-2">
                    <Checkbox
                      checked={selected.includes(g.id)}
                      onCheckedChange={(v) => setSelected((s) => (v === true ? [...s, g.id] : s.filter((x) => x !== g.id)))}
                    />
                    <span className="size-2.5 rounded-full" style={{ background: g.course.color }} />
                    <span className="flex-1 text-sm font-semibold">{g.name}</span>
                    {already && selected.includes(g.id) && (
                      <Badge size="sm" tone="success">
                        {tr('уже по программе')}
                      </Badge>
                    )}
                    {already && !selected.includes(g.id) && (
                      <Badge size="sm" tone="danger">
                        {tr('уберём из программы')}
                      </Badge>
                    )}
                    {other && !already && (
                      <Badge size="sm" tone="warning">
                        {tr('сменит программу')}
                      </Badge>
                    )}
                  </label>
                </li>
              );
            })}
          </ul>
          <Field label={tr('С какого урока начинают новые группы')} hint={tr('Например, если группа уже прошла 20 уроков по старой системе — укажите 21')}>
            <Input type="number" min={1} value={start} onChange={(e) => setStart(Math.max(1, Number(e.target.value)))} className="w-32" />
          </Field>
          <Label className="text-[13px] font-normal text-fg-subtle">{tr('Снимите галочку, чтобы убрать группу из программы: её занятия останутся, номера уроков программы с них снимутся.')}</Label>
        </div>
      </DialogContent>
    </Dialog>
  );
}
