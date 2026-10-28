import { forwardRef } from 'react';
import { StyleSheet, TextInput, View, type TextInputInstance, type TextInputProps } from 'react-native';

import { MAX_FONT_SCALE, useStyles, useTheme, type Theme } from '@/theme';

import { AppText } from './AppText';

export interface TextFieldProps extends Omit<TextInputProps, 'style'> {
  label: string;
}

/** A labeled single-line text input. */
export const TextField = forwardRef<TextInputInstance, TextFieldProps>(function TextField({ label, ...rest }, ref) {
  const { colors } = useTheme();
  const styles = useStyles(createStyles);

  return (
    <View style={styles.container}>
      <AppText variant="subhead" tone="secondary">
        {label}
      </AppText>
      <TextInput
        ref={ref}
        placeholderTextColor={colors.textTertiary}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        accessibilityLabel={label}
        style={styles.input}
        {...rest}
      />
    </View>
  );
});

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    container: {
      gap: theme.spacing.xs,
    },
    input: {
      minHeight: theme.layout.minTouchTarget,
      paddingHorizontal: theme.spacing.md,
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surfaceMuted,
      color: theme.colors.textPrimary,
      fontSize: theme.typography.body.fontSize,
    },
  });
