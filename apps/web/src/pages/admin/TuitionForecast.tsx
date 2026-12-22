import { Card } from '@/components/ui/surface';
import { money } from '@/lib/format';
import { tr } from '@/lib/i18n';

export interface Forecast {
  monthlyMaximum: number;
}

export function TuitionForecast({ data }: { data: Forecast }) {
  return (
    <Card className="border-primary/20 bg-primary/5 p-5 sm:p-6">
      <h2 className="text-sm font-semibold text-fg-muted">{tr('Максимальная выручка за месяц')}</h2>
      <div className="my-2 text-3xl font-bold tabular-nums tracking-tight text-primary sm:text-4xl">
        {money(data.monthlyMaximum)}
      </div>
      <p className="text-xs text-fg-subtle">
        {tr('При полной оплате по тарифам текущих учеников и поступлении всех плановых сумм. До вычета расходов.')}
      </p>
    </Card>
  );
}
