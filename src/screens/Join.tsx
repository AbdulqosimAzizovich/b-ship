import { OnlineSetup } from '@/components/online/OnlineSetup';
import { PageShell } from '@/components/ui/ScreenShell';

/** Where an invitation link leads. */
export function Join() {
  return (
    <PageShell title="You are invited to battle" className="panel max-w-2xl p-5 sm:p-8">
      <OnlineSetup invited />
    </PageShell>
  );
}
