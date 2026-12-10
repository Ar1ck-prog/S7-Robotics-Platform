import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookText, Eye, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { KnowledgeDialog } from '@/components/ai-admin/KnowledgeDialog';
import { Note, SwitchRow } from '@/components/ai-admin/parts';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/data';
import { ConfirmDialog } from '@/components/ui/overlay';
import { Badge, Card } from '@/components/ui/surface';
import { api } from '@/lib/api';
import { errText, KEY, KIND_LABEL, KINDS, type KnowledgeItem, LANG_LABEL, type PublicFact } from '@/lib/ai-admin';
import { tr } from '@/lib/i18n';

export default function KnowledgePage() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: [KEY, 'knowledge'], queryFn: () => api<KnowledgeItem[]>('/ai-admin/knowledge') });
  const preview = useQuery({ queryKey: [KEY, 'knowledge-preview'], queryFn: () => api<PublicFact[]>('/ai-admin/knowledge/preview') });
  const [edit, setEdit] = React.useState<KnowledgeItem | 'new' | null>(null);
  const [del, setDel] = React.useState<KnowledgeItem | null>(null);
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: [KEY, 'knowledge'] });
    void qc.invalidateQueries({ queryKey: [KEY, 'knowledge-preview'] });
  };
  const publish = useMutation({
    mutationFn: (v: { id: string; published: boolean }) => api(`/ai-admin/knowledge/${v.id}`, { method: 'PUT', body: { published: v.published } }),
    onSuccess: (_r, v) => {
      toast.success(v.published ? tr('Запись опубликована: ИИ её видит') : tr('Запись скрыта от ИИ'));
      invalidate();
    },
    onError: (e) => toast.error(errText(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/ai-admin/knowledge/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success(tr('Запись удалена'));
      setDel(null);
      invalidate();
    },
    onError: (e) => toast.error(errText(e)),
  });

  if (list.isLoading) return <ListSkeleton rows={6} />;
  if (list.isError) return <ErrorState error={list.error} onRetry={() => void list.refetch()} />;
  const items = list.data ?? [];

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="grid content-start gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-xl text-sm text-fg-muted">
            {tr(
              'База знаний — единственный источник фактов для ИИ-администратора, кроме курсов, филиалов и расписания групп, если они опубликованы в «Поведение ИИ».',
            )}
          </p>
          <Button onClick={() => setEdit('new')}>
            <Plus />
            {tr('Добавить запись')}
          </Button>
        </div>
        <Note tone="info" className="flex items-start gap-2">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            <b>{tr('Цены публикуются только здесь')}</b>
            {tr(': тарифы из CRM ИИ не видит. Данные учеников, родителей, долги, договоры и телефоны ИИ недоступны никогда.')}
          </span>
        </Note>
        {!items.length ? (
          <Card className="p-4 sm:p-5">
            <EmptyState
              icon={<BookText />}
              title={tr('База знаний пуста')}
              description={tr('Добавьте цены, расписание, адрес, ответы на частые вопросы. Без этого ИИ будет передавать большинство вопросов администратору.')}
              action={<Button onClick={() => setEdit('new')}>{tr('Добавить первую запись')}</Button>}
            />
          </Card>
        ) : (
          KINDS.filter((k) => items.some((i) => i.kind === k)).map((k) => (
            <section key={k} aria-label={KIND_LABEL[k]} className="grid gap-2">
              <h2 className="text-sm font-bold uppercase tracking-wide text-fg-subtle">{KIND_LABEL[k]}</h2>
              {items
                .filter((i) => i.kind === k)
                .map((i) => (
                  <Card key={i.id} className="grid gap-2 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold">{i.title}</p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          <Badge size="sm" tone="outline">
                            {LANG_LABEL[i.lang] ?? i.lang}
                          </Badge>
                          {!i.published && (
                            <Badge size="sm" tone="warning">
                              {tr('Скрыто от ИИ')}
                            </Badge>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button variant="ghost" size="icon-sm" aria-label={tr('Изменить «{0}»', i.title)} onClick={() => setEdit(i)}>
                          <Pencil />
                        </Button>
                        <Button variant="ghost" size="icon-sm" aria-label={tr('Удалить «{0}»', i.title)} onClick={() => setDel(i)}>
                          <Trash2 />
                        </Button>
                      </div>
                    </div>
                    <p className="line-clamp-4 whitespace-pre-wrap text-sm text-fg-muted">{i.content}</p>
                    <SwitchRow
                      label={tr('Опубликовано')}
                      checked={i.published}
                      disabled={publish.isPending}
                      onChange={(v) => publish.mutate({ id: i.id, published: v })}
                    />
                  </Card>
                ))}
            </section>
          ))
        )}
      </div>

      <aside aria-label={tr('Что видит ИИ')} className="xl:sticky xl:top-20 xl:self-start">
        <Card className="p-4 sm:p-5 grid gap-3">
          <div className="flex items-center gap-2">
            <Eye className="size-5 text-brand-500" aria-hidden />
            <h2 className="font-bold">{tr('Что видит ИИ')}</h2>
          </div>
          <p className="text-sm text-fg-subtle">{tr('Точная выдача, которую получает модель сейчас. Проверьте, что здесь нет лишнего.')}</p>
          {preview.isLoading ? (
            <ListSkeleton rows={3} />
          ) : preview.isError ? (
            <ErrorState error={preview.error} onRetry={() => void preview.refetch()} />
          ) : !preview.data?.length ? (
            <p className="rounded-xl bg-surface-2 px-3 py-4 text-sm text-fg-subtle">
              {tr('Пока ничего: ИИ не знает фактов и будет передавать вопросы человеку.')}
            </p>
          ) : (
            <ul className="grid max-h-[60vh] gap-2 overflow-y-auto pr-1">
              {preview.data.map((f) => (
                <li key={f.ref} className="rounded-xl border border-line px-3 py-2">
                  <p className="flex items-center gap-2 text-sm font-semibold">
                    <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-fg-subtle">{f.ref}</span>
                    {f.title}
                  </p>
                  <p className="mt-1 line-clamp-4 whitespace-pre-wrap text-[13px] text-fg-muted">{f.content}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </aside>

      <KnowledgeDialog item={edit && edit !== 'new' ? edit : null} open={!!edit} onOpenChange={(v) => !v && setEdit(null)} />
      <ConfirmDialog
        open={!!del}
        onOpenChange={(v) => !v && setDel(null)}
        title={tr('Удалить запись?')}
        description={tr('«{0}» будет удалена из базы знаний, ИИ перестанет её использовать.', del?.title ?? '')}
        confirmText={tr('Удалить')}
        tone="danger"
        loading={remove.isPending}
        onConfirm={() => del && remove.mutate(del.id)}
      />
    </div>
  );
}
