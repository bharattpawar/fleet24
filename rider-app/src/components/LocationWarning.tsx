import React from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { GpsStatus } from '../services/locationService';
import { appStyles } from '../theme/appStyles';
import { borderRadius, colors, spacing } from '../theme/tokens';
import { Button } from './ui/Button';

/** Above everything else while the phone cannot report a location: dispatch skips the rider then. */
export function LocationWarning({ gpsStatus, isDelivering, onFix }: { gpsStatus: GpsStatus; isDelivering: boolean; onFix: () => void }) {
  if (gpsStatus !== 'services_disabled' && gpsStatus !== 'permission_denied') return null;
  const problem = gpsStatus === 'permission_denied' ? 'Location permission is off' : 'Location is off';
  return (
    <View style={styles.warning} accessibilityRole="alert">
      <View style={styles.row}>
        <Ionicons name="warning" size={24} color={colors.warningText} />
        <Text style={styles.text}>{problem}, so {isDelivering ? 'the customer can’t follow this delivery.' : 'you won’t get orders.'}</Text>
      </View>
      <Button title="Location settings" icon="navigate-circle-outline" variant="secondary" onPress={onFix} />
    </View>
  );
}

const styles = appStyles({
  warning: { marginHorizontal: spacing.md, marginTop: spacing.sm, padding: spacing.md, gap: spacing.md, borderRadius: borderRadius.lg, backgroundColor: colors.warningSurface },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  text: { flex: 1, fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.warningText },
});
