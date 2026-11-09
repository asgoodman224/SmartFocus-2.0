import { StyleSheet, View } from 'react-native';

import { MetricTile, TrendLabel } from '@/components/data';
import { AppText, Card, Divider, ProgressBar } from '@/components/ui';
import { useStyles, type Theme } from '@/theme';
import type { DailySummary } from '@/types/models';
import { formatDuration, formatDurationSpoken, formatNumber } from '@/utils/format';

const formatPercent = (n: number) => `${Math.round(n)}%`;

export function TodaySummaryCard({ summary }: { summary: DailySummary }) {
  const styles = useStyles(createStyles);

  return (
    <Card padding="xl">
      <MetricTile
        size="lg"
        label="Focus score"
        value={summary.focusScore === null ? '–' : String(summary.focusScore)}
        unit={summary.focusScore === null ? undefined : '/ 100'}
        trend={
          <TrendLabel
            change={summary.focusScoreChange}
            format={(n) => `${n} pts`}
            higherIsBetter
            context="vs. yesterday"
          />
        }
      />
      <ProgressBar value={(summary.focusScore ?? 0) / 100} style={styles.progress} />
      <AppText variant="footnote" tone="tertiary" style={styles.explainer}>
        {summary.focusScore === null
          ? "Import today's Screen Time on the Activity tab to get a focus score."
          : 'Based on pickups, uninterrupted time and notifications.'}
      </AppText>

      <Divider style={styles.divider} />

      <View style={styles.metrics}>
        <MetricTile
          label="Screen time"
          value={formatDuration(summary.screenTimeMinutes)}
          valueAccessibilityLabel={formatDurationSpoken(summary.screenTimeMinutes)}
          trend={
            <TrendLabel
              change={summary.screenTimeChangePct}
              format={formatPercent}
              higherIsBetter={false}
            />
          }
        />
        <MetricTile
          label="Pickups"
          value={summary.pickups === null ? '–' : formatNumber(summary.pickups)}
          trend={
            <TrendLabel change={summary.pickupsChangePct} format={formatPercent} higherIsBetter={false} />
          }
        />
        <MetricTile
          label="Phone-free"
          value={summary.longestFocusMinutes === null ? '–' : formatDuration(summary.longestFocusMinutes)}
          valueAccessibilityLabel={
            summary.longestFocusMinutes === null ? 'not measured' : formatDurationSpoken(summary.longestFocusMinutes)
          }
          caption={summary.longestFocusMinutes === null ? 'not measured' : 'longest stretch'}
        />
      </View>
      <AppText variant="caption" tone="tertiary" style={styles.footnote}>
        Changes compared with your 7-day average.
      </AppText>
    </Card>
  );
}

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    progress: {
      marginTop: theme.spacing.md,
    },
    explainer: {
      marginTop: theme.spacing.sm,
    },
    divider: {
      marginVertical: theme.spacing.lg,
    },
    metrics: {
      flexDirection: 'row',
      gap: theme.spacing.md,
    },
    footnote: {
      marginTop: theme.spacing.md,
    },
  });
