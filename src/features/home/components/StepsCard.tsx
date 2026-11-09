import { Platform } from 'react-native';

import { Card, ListRow } from '@/components/ui';
import { formatDuration, formatNumber } from '@/utils/format';

export interface StepsCardProps {
  steps: number | null;
  sleepMinutes: number | null;
  onEnable: () => void;
}

/** Today's steps from the iPhone, or a prompt to turn step counting on. */
export function StepsCard({ steps, sleepMinutes, onEnable }: StepsCardProps) {
  if (steps !== null || sleepMinutes !== null) {
    return (
      <Card padding="none">
        {steps !== null && (
          <ListRow icon="walk-outline" iconTone="success" title="Steps today" value={formatNumber(steps)} />
        )}
        {sleepMinutes !== null && (
          <ListRow icon="moon-outline" iconTone="accent" title="Sleep last night" value={formatDuration(sleepMinutes)} />
        )}
      </Card>
    );
  }
  // Only iPhone can provide step history for now.
  if (Platform.OS !== 'ios') return null;
  return (
    <Card padding="none">
      <ListRow
        icon="walk-outline"
        iconTone="success"
        title="Count your steps"
        subtitle="See how moving more lines up with your mood and focus."
        showChevron
        onPress={onEnable}
      />
    </Card>
  );
}
