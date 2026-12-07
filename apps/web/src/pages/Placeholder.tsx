import { Hammer } from 'lucide-react';
import { useLocation } from 'react-router';
import { EmptyState, PageHeader } from '@/components/ui/data';
import { Card } from '@/components/ui/surface';
import { allItems } from '@/components/layout/nav';
import { useUser } from '@/lib/auth';

export default function Placeholder() {
  const user = useUser();
  const { pathname } = useLocation();
  const item = allItems(user.role).find((i) => i.to === pathname);
  return (
    <>
      <PageHeader title={item?.label ?? 'Раздел'} />
      <Card>
        <EmptyState icon={<Hammer />} title="Раздел в работе" description="Этот экран появится на следующем этапе." />
      </Card>
    </>
  );
}
