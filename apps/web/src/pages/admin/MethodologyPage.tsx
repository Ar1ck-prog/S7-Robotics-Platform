import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpenText, Eye, FileStack, Plus, ShieldAlert } from 'lucide-react';
import * as React from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, PageHeader, Table, Tabs, TabsContent, TabsList, TabsTrigger, Td, Th, Tr } from '@/components/ui/data';
import { Field, Input, NativeSelect, Textarea } from '@/components/ui/form';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { Avatar, Badge, Card, Progress, Skeleton } from '@/components/ui/surface';
import { api } from '@/lib/api';
import type { ProgramDetails, ProgramSummary } from '@/lib/domain';
import { dateTime, plural } from '@/lib/format';
import { useCourses } from '@/lib/queries';
import { tr } from '@/lib/i18n';

export default function MethodologyPage() {
  const [params] = useSearchParams();
  const programs = useQuery({ queryKey: ['programs'], queryFn: () => api<ProgramSummary[]>('/programs') });
  const [creating, setCreating] = React.useState(false);

  return (
    <>
      <PageHeader
        title={tr('Методика')}
        description={tr('Программы курсов: уроки, презентации, видео. Ментору урок открывается автоматически перед занятием.')}
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> {tr('Новая программа')}
          </Button>
        }
      />
      <Tabs defaultValue={params.get('views') ? 'views' : 'programs'}>
        <TabsList>
          <TabsTrigger value="programs">{tr('Программы')}</TabsTrigger>
          <TabsTrigger value="views">{tr('Журнал просмотров')}</TabsTrigger>
        </TabsList>
        <TabsContent value="programs">
          {programs.isLoading ? (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-52 rounded-2xl" />
              ))}
            </div>
          ) : programs.isError ? (
            <ErrorState error={programs.error} onRetry={() => programs.refetch()} />
          ) : !programs.data?.length ? (
            <Card>
              <EmptyState
                icon={<BookOpenText />}
                title={tr('Программ пока нет')}
                description={tr('Создайте программу курса (например, 96 уроков), загрузите файлы пачкой — они сами разложатся по урокам по номеру в названии.')}
                action={
                  <Button onClick={() => setCreating(true)}>
                    <Plus /> {tr('Новая программа')}
                  </Button>
                }
              />
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {programs.data.map((p) => {
                const filled = p.lessonsCount ? Math.round((p.lessonsWithMaterials / p.lessonsCount) * 100) : 0;
                return (
                  <Link key={p.id} to={`/admin/methodology/${p.id}`} className="group block rounded-2xl focus-visible:outline-none">
                    <Card className="relative h-full overflow-hidden p-5 transition-all duration-200 group-hover:-translate-y-0.5 group-hover:shadow-pop group-focus-visible:ring-2 group-focus-visible:ring-brand-500">
                      <span className="absolute inset-x-0 top-0 h-1" style={{ background: p.course?.color ?? 'var(--color-brand-500)' }} aria-hidden />
                      <div className="flex items-start gap-3">
                        <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary-soft-fg">
                          <BookOpenText className="size-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <h3 className="truncate text-base font-bold">{p.name}</h3>
                          <p className="text-[13px] text-fg-subtle">{p.course?.name ?? tr('Без курса')}</p>
                        </div>
                      </div>
                      <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-surface-2/60 p-3 text-center">
                        <div>
                          <div className="tabular text-lg font-extrabold">{p.lessonsCount}</div>
                          <div className="text-[11px] font-semibold text-fg-subtle">{plural(p.lessonsCount, ['урок', 'урока', 'уроков'])}</div>
                        </div>
                        <div>
                          <div className="tabular text-lg font-extrabold">{p.materialsReady}</div>
                          <div className="text-[11px] font-semibold text-fg-subtle">{tr('файлов готово')}</div>
                        </div>
                        <div>
                          <div className="tabular text-lg font-extrabold">{p.groups.length}</div>
                          <div className="text-[11px] font-semibold text-fg-subtle">{plural(p.groups.length, ['группа', 'группы', 'групп'])}</div>
                        </div>
                      </div>
                      <div className="mt-4">
                        <div className="mb-1.5 flex justify-between text-xs font-semibold">
                          <span className="text-fg-subtle">{tr('Уроки с материалами')}</span>
                          <span className="tabular">{filled}%</span>
                        </div>
                        <Progress value={filled} tone={filled === 100 ? 'success' : 'brand'} />
                      </div>
                      {p.materialsFailed > 0 && (
                        <Badge tone="danger" size="sm" className="mt-3">
                          {tr('Ошибок обработки:')} {p.materialsFailed}
                        </Badge>
                      )}
                      {p.groups.length > 0 && (
                        <p className="mt-3 truncate text-xs text-fg-subtle">
                          {tr('Группы:')} {p.groups.map((g) => g.name).join(', ')}
                        </p>
                      )}
                    </Card>
                  </Link>
                );
              })}
            </div>
          )}
        </TabsContent>
        <TabsContent value="views">
          <ViewsLog userId={params.get('views') ?? undefined} />
        </TabsContent>
      </Tabs>
      <CreateProgramDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}

function CreateProgramDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const courses = useCourses();
  const [form, setForm] = React.useState({ name: '', courseId: '', lessonsCount: 96, description: '' });
  const m = useMutation({
    mutationFn: () =>
      api<ProgramDetails>('/programs', { method: 'POST', body: { ...form, courseId: form.courseId || null, description: form.description || null } }),
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: ['programs'] });
      toast.success(tr('Программа создана: {0} {1}', p.lessons.length, plural(p.lessons.length, ['урок', 'урока', 'уроков'])));
      onOpenChange(false);
      navigate(`/admin/methodology/${p.id}`);
    },
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={tr('Новая программа')}
        description={tr('Уроки 1…N создадутся сразу — потом загрузите в них материалы пачкой.')}
        footer={
          <Button loading={m.isPending} disabled={form.name.trim().length < 2} onClick={() => m.mutate()}>
            {tr('Создать')}
          </Button>
        }
      >
        <div className="grid gap-4">
          <Field label={tr('Название')} required>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={tr('LEGO A — базовый год')} autoFocus />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tr('Курс')}>
              <NativeSelect value={form.courseId} onChange={(e) => setForm({ ...form, courseId: e.target.value })}>
                <option value="">{tr('Без курса')}</option>
                {courses.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label={tr('Количество уроков')} hint={tr('Можно добавить позже')}>
              <Input type="number" min={0} max={400} value={form.lessonsCount} onChange={(e) => setForm({ ...form, lessonsCount: Number(e.target.value) })} />
            </Field>
          </div>
          <Field label={tr('Описание')}>
            <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface ViewRow {
  id: string;
  createdAt: string;
  page: number | null;
  ip: string | null;
  userId: string;
  userName: string;
  role: string;
  materialTitle: string;
  lessonNumber: number;
  lessonTopic: string;
  groupName: string | null;
}

function ViewsLog({ userId }: { userId?: string }) {
  const [filter, setFilter] = React.useState(userId ?? '');
  const q = useQuery({
    queryKey: ['methodology-views', filter],
    queryFn: () =>
      api<{ items: ViewRow[]; summary: { userId: string; userName: string; views: number; lastAt: string }[] }>('/methodology/views', {
        query: { userId: filter || undefined },
      }),
  });
  if (q.isLoading) return <Skeleton className="h-60 rounded-2xl" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return (
    <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
      <Card className="content-start p-4">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-bold">
          <Eye className="size-4 text-primary" /> {tr('Просмотры за 30 дней')}
        </h3>
        <div className="grid gap-1">
          <button
            type="button"
            onClick={() => setFilter('')}
            className={`rounded-lg px-2 py-1.5 text-left text-sm ${!filter ? 'bg-primary-soft font-semibold text-primary-soft-fg' : 'hover:bg-surface-2'}`}
          >
            {tr('Все пользователи')}
          </button>
          {q.data?.summary.map((s) => (
            <button
              key={s.userId}
              type="button"
              onClick={() => setFilter(s.userId)}
              className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm ${filter === s.userId ? 'bg-primary-soft font-semibold text-primary-soft-fg' : 'hover:bg-surface-2'}`}
            >
              <Avatar name={s.userName} size={26} />
              <span className="min-w-0 flex-1 truncate">{s.userName}</span>
              <span className="tabular text-xs text-fg-subtle">{s.views}</span>
            </button>
          ))}
        </div>
      </Card>
      <Card className="overflow-hidden">
        {!q.data?.items.length ? (
          <EmptyState icon={<FileStack />} title={tr('Просмотров пока нет')} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{tr('Когда')}</Th>
                <Th>{tr('Кто')}</Th>
                <Th>{tr('Материал')}</Th>
                <Th>{tr('Стр.')}</Th>
              </tr>
            </thead>
            <tbody>
              {q.data.items.map((v) => (
                <Tr key={v.id}>
                  <Td className="whitespace-nowrap text-fg-subtle">{dateTime(v.createdAt)}</Td>
                  <Td>
                    <div className="font-semibold">{v.userName}</div>
                    <div className="text-xs text-fg-subtle">
                      {v.groupName ?? tr('предпросмотр')} {v.ip ? `· ${v.ip}` : ''}
                    </div>
                  </Td>
                  <Td>
                    <div className="font-semibold">
                      №{v.lessonNumber} · {v.lessonTopic}
                    </div>
                    <div className="text-xs text-fg-subtle">{v.materialTitle}</div>
                  </Td>
                  <Td className="tabular">{v.page ?? '▶'}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <p className="flex items-center gap-2 text-xs text-fg-subtle lg:col-span-2">
        <ShieldAlert className="size-4" /> {tr('При слишком быстром перелистывании администраторы получают уведомление. Порог настраивается в «Настройках».')}
      </p>
    </div>
  );
}
