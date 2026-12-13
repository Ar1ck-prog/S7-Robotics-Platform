import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Database, ShieldCheck, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { Note, SwitchRow } from '@/components/ai-admin/parts';
import { Card } from '@/components/ui/surface';
import { errText } from '@/lib/ai-admin';
import { AI_KEY, type DataAccessOverview } from '@/lib/ai-access';
import { api } from '@/lib/api';
import { tr } from '@/lib/i18n';

/** The two master switches and the state of the SELECT-only database role. */
export function GlobalSwitches({ data }: { data: DataAccessOverview }) {
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: (patch: { aiEnabled?: boolean; dataAccessEnabled?: boolean }) => api('/ai-admin/data-access/global', { method: 'PUT', body: patch }),
    onSuccess: () => {
      toast.success(tr('Сохранено'));
      void qc.invalidateQueries({ queryKey: [AI_KEY] });
    },
    onError: (e) => toast.error(errText(e)),
  });
  const g = data.global;
  return (
    <Card className="grid gap-4 p-4 sm:p-5">
      <h2 className="font-bold">{tr('Общие выключатели')}</h2>
      <SwitchRow
        label={tr('ИИ включён')}
        description={tr('Главный выключатель всех ИИ-ассистентов: внутреннего, преподавателей, родителей и WhatsApp.')}
        checked={g.aiEnabled}
        disabled={save.isPending}
        onChange={(v) => save.mutate({ aiEnabled: v })}
      />
      {!g.aiEnabled && (
        <Note tone="danger" className="flex items-start gap-2">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{tr('ИИ выключен: ни один ассистент не отвечает. Пользователи увидят сообщение «ИИ отключён».')}</span>
        </Note>
      )}
      <SwitchRow
        label={tr('Доступ ИИ к данным платформы')}
        description={tr('Когда выключен, ИИ отвечает без обращения к данным центра: ученикам, группам, оплатам и др.')}
        checked={g.dataAccessEnabled}
        disabled={save.isPending}
        onChange={(v) => save.mutate({ dataAccessEnabled: v })}
      />
      {!g.dataAccessEnabled && (
        <Note tone="warning" className="flex items-start gap-2">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{tr('Доступ к данным выключен: ИИ не видит данные центра и не сможет ответить на вопросы по ним, настройки ниже не действуют.')}</span>
        </Note>
      )}
      <Note tone={data.readerRole ? 'success' : 'info'} className="flex items-start gap-2">
        {data.readerRole ? <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <Database className="mt-0.5 size-4 shrink-0" aria-hidden />}
        <span>
          {data.readerRole
            ? tr('Запросы ИИ выполняются от отдельной роли базы данных только с правом SELECT — записать что-либо она технически не может.')
            : tr(
                'Отдельная роль базы данных только с правом SELECT не настроена. Запросы ИИ всё равно выполняются в транзакциях READ ONLY, поэтому изменить данные они не могут.',
              )}
        </span>
      </Note>
    </Card>
  );
}
