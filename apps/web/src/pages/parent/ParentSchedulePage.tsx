import { WeekCalendar } from '@/components/shared/WeekCalendar';
import { PageHeader } from '@/components/ui/data';
import { tr } from '@/lib/i18n';

export default function ParentSchedulePage() {
  return (
    <>
      <PageHeader title={tr('Расписание')} description={tr('Занятия ваших детей. Переносы и отмены видны сразу.')} />
      <WeekCalendar />
    </>
  );
}
