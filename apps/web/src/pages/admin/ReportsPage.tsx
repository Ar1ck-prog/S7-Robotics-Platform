import { Banknote, CalendarCheck, FileSpreadsheet, FileText, HandCoins, Receipt, TriangleAlert, Users, Wallet } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';
import { MonthPicker } from '@/components/finance/shared';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/data';
import { Card } from '@/components/ui/surface';
import { download } from '@/lib/api';
import { currentPeriod, monthLabel } from '@/lib/finance';
import { tr } from '@/lib/i18n';

type ExportType = 'invoices' | 'payments' | 'debtors' | 'students' | 'attendance' | 'payroll' | 'expenses';
const REPORTS: { type: ExportType; title: string; text: string; icon: React.ComponentType<{ className?: string }>; monthly: boolean }[] = [
  {
    type: 'invoices',
    title: tr('Начисления'),
    text: tr('Все счета за месяц: ученик, родитель, сумма, скидка, оплачено, долг, статус.'),
    icon: Receipt,
    monthly: true,
  },
  {
    type: 'payments',
    title: tr('Оплаты'),
    text: tr('Поступления за месяц по дням и способам оплаты — для сверки с кассой и банком.'),
    icon: Banknote,
    monthly: true,
  },
  { type: 'debtors', title: tr('Должники'), text: tr('Кто и сколько должен на сегодня, с телефонами и днями просрочки.'), icon: TriangleAlert, monthly: false },
  { type: 'students', title: tr('Ученики'), text: tr('Список учеников: группа, ментор, родители, статус, дата начала.'), icon: Users, monthly: false },
  { type: 'attendance', title: tr('Посещаемость'), text: tr('Каждая отметка за месяц: дата, группа, ученик, статус.'), icon: CalendarCheck, monthly: true },
  { type: 'payroll', title: tr('Зарплаты'), text: tr('Расчёт по менторам: занятия, ставка, бонусы, удержания, к выплате.'), icon: HandCoins, monthly: true },
  { type: 'expenses', title: tr('Расходы'), text: tr('Расходы центра за месяц по категориям.'), icon: Wallet, monthly: true },
];

export default function ReportsPage() {
  const [period, setPeriod] = React.useState(currentPeriod());
  const [busy, setBusy] = React.useState<string | null>(null);

  const get = async (type: ExportType, format: 'xlsx' | 'csv', monthly: boolean) => {
    const key = `${type}.${format}`;
    setBusy(key);
    const title = REPORTS.find((r) => r.type === type)!.title;
    const suffix = monthly ? `-${period.slice(0, 7)}` : `-${new Date().toLocaleDateString('sv-SE')}`;
    try {
      await download('/reports/export', `S7 ${title}${suffix}.${format}`, { type, period, format });
    } catch {
      toast.error(tr('Не получилось выгрузить отчёт'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHeader
        title={tr('Отчёты')}
        description={tr('Выгрузки в Excel и CSV. Суммы в тенге, даты — датами, итоги посчитаны.')}
        actions={<MonthPicker value={period} onChange={setPeriod} max={currentPeriod()} />}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {REPORTS.map((r) => (
          <Card key={r.type} className="flex flex-col p-5">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
                <r.icon className="size-5" />
              </span>
              <div className="min-w-0">
                <h2 className="font-bold text-fg">{r.title}</h2>
                <div className="text-xs font-medium text-fg-subtle">{r.monthly ? monthLabel(period) : tr('На сегодня')}</div>
              </div>
            </div>
            <p className="mt-3 flex-1 text-sm text-fg-muted">{r.text}</p>
            <div className="mt-4 flex gap-2">
              <Button className="flex-1" variant="soft" loading={busy === `${r.type}.xlsx`} disabled={!!busy} onClick={() => get(r.type, 'xlsx', r.monthly)}>
                <FileSpreadsheet /> Excel
              </Button>
              <Button variant="secondary" loading={busy === `${r.type}.csv`} disabled={!!busy} onClick={() => get(r.type, 'csv', r.monthly)}>
                <FileText /> CSV
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
