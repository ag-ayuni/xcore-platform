/** Names and project stage of this installation, as set in System settings. */
import { useSettings } from '@/api/hooks';

import { PROJECT_STAGES } from './stages';

export function useBrand() {
  const org = useSettings().data?.settings.organization;
  return {
    short: org?.short_name || 'Al-Ayuni',
    platform: org?.platform_name || 'Business Process Hub',
    tagline: org?.tagline || 'Business Process Index & Governance',
    stage: PROJECT_STAGES.find((s) => s.id === org?.stage),
  };
}
