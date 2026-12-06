import { Compass } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/data';

export default function NotFound() {
  return (
    <div className="grid min-h-[60dvh] place-items-center">
      <EmptyState
        icon={<Compass />}
        title="Страница не найдена"
        description="Возможно, ссылка устарела или у вас нет доступа к этому разделу."
        action={
          <Button asChild>
            <Link to="/">На главную</Link>
          </Button>
        }
      />
    </div>
  );
}
