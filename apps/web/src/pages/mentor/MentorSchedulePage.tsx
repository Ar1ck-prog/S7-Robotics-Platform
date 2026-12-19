import { useNavigate } from 'react-router';
import { WeekCalendar } from '@/components/shared/WeekCalendar';
import { PageHeader } from '@/components/ui/data';
import { tr } from '@/lib/i18n';

export default function MentorSchedulePage() {
  const navigate = useNavigate();
  return (
    <>
      <PageHeader title={tr('Моё расписание')} description={tr('Ваши занятия и замены по неделям')} />
      <WeekCalendar showTrials onLessonClick={(l) => navigate(`/mentor/lesson/${l.id}`)} />
    </>
  );
}
