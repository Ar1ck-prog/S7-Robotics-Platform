import { useNavigate } from 'react-router';
import { WeekCalendar } from '@/components/shared/WeekCalendar';
import { PageHeader } from '@/components/ui/data';

export default function MentorSchedulePage() {
  const navigate = useNavigate();
  return (
    <>
      <PageHeader title="Моё расписание" description="Ваши занятия и замены по неделям" />
      <WeekCalendar onLessonClick={(l) => navigate(`/mentor/lesson/${l.id}`)} />
    </>
  );
}
