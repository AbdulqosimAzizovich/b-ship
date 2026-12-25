import { SettingsForm } from '@/components/SettingsForm';
import { PageShell } from '@/components/ui/ScreenShell';

export function SettingsScreen() {
  return (
    <PageShell title="Settings" className="panel max-w-2xl p-6 sm:p-8">
      <SettingsForm rules />
    </PageShell>
  );
}
