import { useEffect } from 'react';

import type { EmptyStateProps } from '@/components/ui';
import type { InsightsReport } from '@/types/models';

/** How often to check back while the API is still writing insights. */
const POLL_MS = 5000;

/** What to show in place of insight cards, or null when there are cards to show. */
export function insightsPlaceholder(report: InsightsReport): Omit<EmptyStateProps, 'compact'> | null {
  if (report.insights.length > 0) return null;
  switch (report.insightsStatus) {
    case 'generating':
      return {
        icon: 'sparkles-outline',
        title: 'Analyzing your data…',
        message: 'SmartFocus is writing insights from your recent data. This can take a minute.',
      };
    case 'notEnoughData':
      return {
        icon: 'bulb-outline',
        title: 'No insights yet',
        message: 'Insights appear after 3 days of phone data, steps or check-ins.',
      };
    case 'unavailable':
      return {
        icon: 'cloud-offline-outline',
        title: 'Insights unavailable',
        message: "Insights couldn't be written right now. Pull down to try again later.",
      };
    case 'ready':
      return {
        icon: 'bulb-outline',
        title: 'Nothing stands out yet',
        message: 'Nothing in your recent data stood out. Check back after a few more days.',
      };
    default:
      // The study server doesn't write insights yet.
      return {
        icon: 'bulb-outline',
        title: 'Insights are coming',
        message: 'Written insights will appear here in a later version. Your data is already being collected.',
      };
  }
}

/** Re-fetches every few seconds while insights are being written. */
export function usePollWhileGenerating(report: InsightsReport | undefined, revalidate: () => void) {
  const isGenerating = report?.insightsStatus === 'generating';
  useEffect(() => {
    if (!isGenerating) return;
    const timer = setInterval(revalidate, POLL_MS);
    return () => clearInterval(timer);
  }, [isGenerating, revalidate]);
}
