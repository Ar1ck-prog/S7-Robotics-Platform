import * as React from 'react';
import { useNavigate } from 'react-router';
import { LessonActions } from '@/components/shared/LessonActions';
import { WeekCalendar } from '@/components/shared/WeekCalendar';
import { PageHeader } from '@/components/ui/data';
import { NativeSelect } from '@/components/ui/form';
import { useBranchId } from '@/lib/branch';
import { useMentors } from '@/lib/queries';

export default function SchedulePage() {
  const navigate = useNavigate();
  const mentors = useMentors();
  const branchId = useBranchId(); // from the top bar
  const [mentorId, setMentorId] = React.useState('');

  return (
    <>
      <PageHeader title="Расписание" description="Все занятия центра по неделям. Перенос, замена и отмена — в меню занятия." />
      <WeekCalendar
        filters={{ branchId: branchId || undefined, mentorId: mentorId || undefined }}
        onLessonClick={(l) => navigate(`/admin/groups/${l.groupId}`)}
        renderActions={(l) => <LessonActions lesson={l} />}
        toolbar={
          <>
            <NativeSelect aria-label="Ментор" className="w-52" value={mentorId} onChange={(e) => setMentorId(e.target.value)}>
              <option value="">Все менторы</option>
              {mentors.data?.items.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.fullName}
                </option>
              ))}
            </NativeSelect>
          </>
        }
      />
    </>
  );
}
