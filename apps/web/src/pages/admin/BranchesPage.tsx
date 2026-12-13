import { PageHeader } from '@/components/ui/data';
import { CatalogSettings } from '@/components/admin/CatalogSettings';
import { tr } from '@/lib/i18n';

/** Dedicated branch management entry point; API remains the source of authorization. */
export default function BranchesPage() {
  return (
    <div className="grid gap-5">
      <PageHeader title={tr('Филиалы')}description={tr('Управление филиалами центра и их реквизитами.')} />
      <CatalogSettings />
    </div>
  );
}
