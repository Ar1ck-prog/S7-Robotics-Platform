import { WeekCalendar } from '@/components/shared/WeekCalendar';
import { PageHeader } from '@/components/ui/data';

export default function ParentSchedulePage() {
  return (
    <>
      <PageHeader title="Расписание" description="Занятия ваших детей. Переносы и отмены видны сразу." />
      <WeekCalendar />
    </>
  );
}
