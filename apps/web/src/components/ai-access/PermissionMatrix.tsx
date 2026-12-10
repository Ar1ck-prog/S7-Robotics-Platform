import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Lock } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { Note } from '@/components/ai-admin/parts';
import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/overlay';
import { Badge, Card } from '@/components/ui/surface';
import { errText } from '@/lib/ai-admin';
import { AI_KEY, type AccessLevel, type DataAccessOverview, LEVEL_HINT, LEVEL_LABEL, LEVEL_RANK, LEVELS, type ProfileView } from '@/lib/ai-access';
import { api } from '@/lib/api';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const BLOCKED = tr('Недоступно для этого профиля (ограничение безопасности)');

/** 19 categories × 4 levels for one profile. Levels above the code-level ceiling are disabled. */
export function PermissionMatrix({ view, data }: { view: ProfileView; data: DataAccessOverview }) {
  const qc = useQueryClient();
  const cats = Object.keys(data.labels.categories);
  const [draft, setDraft] = React.useState<Record<string, AccessLevel>>({ ...view.configured });
  // reset when another profile is opened or the server state changes
  const sig = JSON.stringify(view.configured);
  React.useEffect(() => setDraft({ ...view.configured }), [view.profile, sig]); // eslint-disable-line react-hooks/exhaustive-deps

  const changed = cats.filter((c) => draft[c] !== view.configured[c]);
  const save = useMutation({
    mutationFn: () =>
      api(`/ai-admin/data-access/${view.profile}/permissions`, { method: 'PUT', body: { levels: Object.fromEntries(changed.map((c) => [c, draft[c]])) } }),
    onSuccess: () => {
      toast.success(tr('Права доступа сохранены'));
      void qc.invalidateQueries({ queryKey: [AI_KEY] });
    },
    onError: (e) => toast.error(errText(e)),
  });

  return (
    <Card className="grid gap-4 p-4 sm:p-5">
      <div>
        <h2 className="font-bold">{tr('Права на данные')}</h2>
        <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-success">
          <Lock className="size-4 shrink-0" aria-hidden />
          {tr('ИИ имеет доступ только на чтение. Права записи не существуют.')}
        </p>
      </div>
      {view.profile === 'whatsapp' && (
        <Note tone="warning">
          {tr(
            'Внешний ИИ в WhatsApp никогда не получает персональные данные (ученики, родители, платежи, долги, договоры): они заблокированы в коде независимо от этих настроек. Доступны только публичная информация и обезличенная статистика.',
          )}
        </Note>
      )}
      <ul className="grid gap-2" aria-label={tr('Категории данных')}>
        {cats.map((cat) => {
          const ceiling = view.ceiling[cat];
          const configured = view.configured[cat];
          const effective = view.effective[cat];
          const differs = effective !== configured;
          return (
            <li key={cat} className="grid gap-2 rounded-xl border border-line px-3 py-2.5 lg:grid-cols-[13rem_minmax(0,1fr)] lg:items-center">
              <div className="min-w-0">
                <p className="text-sm font-semibold">{data.labels.categories[cat]}</p>
                {differs && (
                  <Badge tone="warning" className="mt-1" title={tr('Настроено «{0}», но действует «{1}»', LEVEL_LABEL[configured], LEVEL_LABEL[effective])}>
                    {tr('Действует:')} {LEVEL_LABEL[effective]}
                  </Badge>
                )}
              </div>
              <div role="radiogroup" aria-label={data.labels.categories[cat]} className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {LEVELS.map((lv) => {
                  const off = LEVEL_RANK[lv] > LEVEL_RANK[ceiling];
                  const on = draft[cat] === lv;
                  const btn = (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={on}
                      disabled={off}
                      onClick={() => setDraft((d) => ({ ...d, [cat]: lv }))}
                      title={off ? BLOCKED : LEVEL_HINT[lv]}
                      className={cn(
                        'h-10 w-full rounded-lg border px-2 text-[13px] font-semibold leading-tight transition-colors',
                        on ? 'border-primary bg-primary text-primary-fg' : 'border-line bg-surface text-fg hover:bg-surface-2',
                        off && 'cursor-not-allowed opacity-40 hover:bg-surface',
                      )}
                    >
                      {LEVEL_LABEL[lv]}
                    </button>
                  );
                  return off ? (
                    <Tooltip key={lv} content={BLOCKED}>
                      <span className="block">{btn}</span>
                    </Tooltip>
                  ) : (
                    <React.Fragment key={lv}>{btn}</React.Fragment>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        <Button loading={save.isPending} disabled={!changed.length} onClick={() => save.mutate()}>
          {tr('Сохранить права')}
        </Button>
        <Button variant="ghost" disabled={!changed.length || save.isPending} onClick={() => setDraft({ ...view.configured })}>
          {tr('Сбросить')}
        </Button>
        <span className="text-sm text-fg-subtle">{changed.length ? tr('Изменено категорий: {0}', changed.length) : tr('Все изменения сохранены')}</span>
      </div>
    </Card>
  );
}
