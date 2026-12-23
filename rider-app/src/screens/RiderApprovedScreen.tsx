import React from 'react';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '../components/ui/Button';
import { SuccessTick } from '../components/ui/SuccessTick';
import { appStyles } from '../theme/appStyles';
import { colors, spacing } from '../theme/tokens';

/** Shown once, to a rider who was waiting when the approval came in. */
export function RiderApprovedScreen({ onContinue }: { onContinue: () => void }) {
  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.message} accessibilityLiveRegion="polite">
        <SuccessTick />
        <Text accessibilityRole="header" style={styles.title}>You’re approved</Text>
        <Text style={styles.text}>Go online on Home to get your first order.</Text>
      </View>
      <Button title="Go to Home" variant="onDark" height={64} onPress={onContinue} style={styles.button} />
    </SafeAreaView>
  );
}

const styles = appStyles({
  safe: { flex: 1, backgroundColor: colors.primaryDark },
  message: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  title: { fontSize: 32, lineHeight: 40, fontWeight: '800', color: colors.textWhite, marginTop: spacing.xl, textAlign: 'center' },
  text: { fontSize: 18, lineHeight: 26, color: colors.textWhite, marginTop: spacing.sm, textAlign: 'center' },
  button: { margin: spacing.lg, width: '100%', maxWidth: 528, alignSelf: 'center', paddingHorizontal: spacing.lg },
});
