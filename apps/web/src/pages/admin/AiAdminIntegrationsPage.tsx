import { DeepSeekCard } from '@/components/ai-admin/DeepSeekCard';
import { WhatsAppCard } from '@/components/ai-admin/WhatsAppCard';

/** «ИИ-администратор → Интеграции»: WhatsApp Cloud API and the DeepSeek key. */
export default function AiAdminIntegrationsPage() {
  return (
    <div className="mx-auto grid max-w-4xl gap-5">
      <WhatsAppCard />
      <DeepSeekCard />
    </div>
  );
}
