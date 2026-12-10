import { useMutation, useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { Note } from '@/components/ai-admin/parts';
import { Button } from '@/components/ui/button';
import { Field, Input, NativeSelect } from '@/components/ui/form';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { Skeleton } from '@/components/ui/surface';
import { api } from '@/lib/api';
import { errText, KEY, type Template } from '@/lib/ai-admin';
import { tr } from '@/lib/i18n';

/** Approved WhatsApp templates from Meta; the only way to write to a customer after the 24-hour window. */
export function TemplateDialog({
  conversationId,
  open,
  onOpenChange,
  onSent,
}: {
  conversationId: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSent: () => void;
}) {
  const [refresh, setRefresh] = React.useState(0);
  const q = useQuery({
    queryKey: [KEY, 'templates', refresh],
    queryFn: () => api<Template[]>('/ai-admin/templates', { query: { refresh: refresh > 0 ? true : undefined } }),
    enabled: open,
    retry: false,
    staleTime: 60_000,
  });
  const approved = (q.data ?? []).filter((t) => t.status === 'APPROVED');
  const [pick, setPick] = React.useState('');
  const [params, setParams] = React.useState<string[]>([]);
  const tpl = approved.find((t) => `${t.name}|${t.language}` === pick);
  React.useEffect(() => {
    setParams(Array.from({ length: tpl?.bodyParams ?? 0 }, () => ''));
  }, [tpl?.name, tpl?.language, tpl?.bodyParams]);
  const send = useMutation({
    mutationFn: () => api(`/ai-admin/conversations/${conversationId}/template`, { method: 'POST', body: { name: tpl!.name, language: tpl!.language, params } }),
    onSuccess: () => {
      toast.success(tr('Шаблон поставлен в очередь на отправку'));
      onSent();
      onOpenChange(false);
    },
    onError: (e) => toast.error(errText(e)),
  });
  const preview = tpl?.bodyText?.replace(/\{\{\s*(\d+)\s*\}\}/g, (_m, n: string) => params[Number(n) - 1] || `{{${n}}}`);
  const ready = !!tpl && params.every((p) => p.trim());
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={tr('Отправить шаблон WhatsApp')}
        description={tr('Шаблоны одобряет Meta. Они нужны, чтобы написать клиенту, когда окно 24 часа закрыто.')}
        footer={
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              {tr('Отмена')}
            </Button>
            <Button disabled={!ready} loading={send.isPending} onClick={() => send.mutate()}>
              {tr('Отправить шаблон')}
            </Button>
          </>
        }
      >
        <div className="grid gap-4">
          {q.isLoading ? (
            <Skeleton className="h-24 rounded-xl" />
          ) : q.isError ? (
            <Note tone="danger">{errText(q.error, tr('Не удалось загрузить шаблоны'))}</Note>
          ) : !approved.length ? (
            <Note tone="warning">{tr('Одобренных шаблонов нет. Создайте шаблон в Meta Business Manager и дождитесь одобрения, затем обновите список.')}</Note>
          ) : (
            <>
              <Field label={tr('Шаблон')}>
                <NativeSelect value={pick} onChange={(e) => setPick(e.target.value)}>
                  <option value="">{tr('Выберите шаблон…')}</option>
                  {approved.map((t) => (
                    <option key={`${t.name}|${t.language}`} value={`${t.name}|${t.language}`}>
                      {t.name} · {t.language}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              {tpl && (
                <>
                  {params.map((p, i) => (
                    <Field key={i} label={tr('Параметр {{{0}}}', i + 1)}>
                      <Input value={p} maxLength={1024} onChange={(e) => setParams((cur) => cur.map((x, j) => (j === i ? e.target.value : x)))} />
                    </Field>
                  ))}
                  <div className="rounded-xl bg-surface-2 px-3 py-2.5 text-sm">
                    <p className="mb-1 text-xs font-semibold text-fg-subtle">{tr('Так увидит клиент')}</p>
                    <p className="whitespace-pre-wrap">{preview ?? tr('(текст шаблона недоступен)')}</p>
                  </div>
                </>
              )}
            </>
          )}
          <Button variant="ghost" size="sm" className="justify-self-start" onClick={() => setRefresh((n) => n + 1)} loading={q.isFetching && !q.isLoading}>
            <RefreshCw />
            {tr('Обновить список из Meta')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
