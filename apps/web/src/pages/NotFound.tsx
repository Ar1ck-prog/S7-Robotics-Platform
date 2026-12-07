import { Compass } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/data';
import { tr } from '@/lib/i18n';

export default function NotFound() {
  return (
    <div className="grid min-h-[60dvh] place-items-center">
      <EmptyState
        icon={<Compass />}
        title={tr('Страница не найдена')}
        description={tr('Возможно, ссылка устарела или у вас нет доступа к этому разделу.')}
        action={
          <Button asChild>
            <Link to="/">{tr('На главную')}</Link>
          </Button>
        }
      />
    </div>
  );
}
