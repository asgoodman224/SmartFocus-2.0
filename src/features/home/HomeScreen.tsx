import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import { InsightCard } from '@/components/data';
import { AsyncContent, Card, EmptyState, ListRow, Screen, ScreenHeader, Section } from '@/components/ui';
import { onDeviceDataSynced } from '@/device/deviceSync';
import { insightsPlaceholder, usePollWhileGenerating } from '@/features/insights/insightStatus';
import { SupportCard } from '@/features/insights/SupportCard';
import { useAsync } from '@/hooks/useAsync';
import { useRevalidateOnFocus } from '@/hooks/useRevalidateOnFocus';
import { api } from '@/services';
import { useStyles, type Theme } from '@/theme';
import { formatLongDate, getGreeting } from '@/utils/format';

import { DataCollectionCard } from './components/DataCollectionCard';
import { StepsCard } from './components/StepsCard';
import { TodaySummaryCard } from './components/TodaySummaryCard';
import { WeeklyScreenTimeCard } from './components/WeeklyScreenTimeCard';

export default function HomeScreen() {
  const router = useRouter();
  const styles = useStyles(createStyles);

  const summary = useAsync(() => api.getDailySummary());
  const weekly = useAsync(() => api.getWeeklyScreenTime());
  const insights = useAsync(() => api.getInsightsReport('week'));
  usePollWhileGenerating(insights.data, insights.revalidate);

  // Hides the check-in prompt after the user checks in on the Check-In tab.
  useRevalidateOnFocus(summary.revalidate);
  // New steps arrive whenever the phone syncs.
  useEffect(() => onDeviceDataSynced(summary.revalidate), [summary.revalidate]);

  const refreshAll = () => {
    summary.refresh();
    weekly.refresh();
    insights.refresh();
  };

  return (
    <Screen onRefresh={refreshAll} refreshing={summary.isRefreshing}>
      <ScreenHeader eyebrow={formatLongDate()} title={getGreeting()} />

      {/* Hidden once everything is on. */}
      <DataCollectionCard />

      <Section title="Today">
        <AsyncContent state={summary}>
          {(data) => (
            <View style={styles.stack}>
              <TodaySummaryCard summary={data} />
              <StepsCard steps={data.steps} sleepMinutes={data.sleepMinutes} onEnable={() => router.navigate('/settings')} />
              {!data.hasCheckedInToday && (
                <Card padding="none">
                  <ListRow
                    icon="create-outline"
                    iconTone="accent"
                    title="How are you feeling today?"
                    subtitle="A 30-second check-in connects your habits to how you feel."
                    showChevron
                    onPress={() => router.navigate('/check-in')}
                  />
                </Card>
              )}
            </View>
          )}
        </AsyncContent>
      </Section>

      <Section
        title="Screen time"
        description="Last 7 days"
        action={{ label: 'Details', onPress: () => router.navigate('/activity') }}
      >
        <AsyncContent state={weekly}>{(days) => <WeeklyScreenTimeCard days={days} />}</AsyncContent>
      </Section>

      <Section
        title="Latest insight"
        action={{ label: 'All insights', onPress: () => router.navigate('/insights') }}
      >
        <AsyncContent state={insights}>
          {(report) => {
            const placeholder = insightsPlaceholder(report);
            // Wellbeing tips are the most useful one to surface on Home.
            const featured = report.insights.find((i) => i.kind === 'wellbeing') ?? report.insights[0];
            return (
              <View style={styles.stack}>
                {report.showSupportResources && <SupportCard />}
                {placeholder ? <EmptyState {...placeholder} compact /> : <InsightCard insight={featured} />}
              </View>
            );
          }}
        </AsyncContent>
      </Section>
    </Screen>
  );
}

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    stack: {
      gap: theme.spacing.md,
    },
  });
