import React from 'react';
import { View, Text, Switch, TouchableOpacity, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { borderRadius, colors, LARGE_TEXT, spacing } from '../theme/tokens';
import { useRestaurantAuth } from '../context/RestaurantAuthContext';
import { appStyles } from '../theme/appStyles';

export type ConnectionStatus = 'Connected' | 'Reconnecting' | 'Offline';

interface KitchenHeaderProps {
  onOutletPress?: () => void;
  /** Orders only: the live connection, shown as a dot with its word. */
  connection?: ConnectionStatus;
  connectionLabel?: string;
  /** Orders only: opens the sound and refresh sheet. */
  onMenuPress?: () => void;
  /** Muted alerts must be visible without opening the sheet. */
  muted?: boolean;
}

const DOTS: Record<ConnectionStatus, string> = {
  Connected: colors.limeAccent,
  Reconnecting: colors.accent,
  Offline: colors.rejectedLight,
};

/** One dark row: who you are, whether orders are live, and the switch that takes orders. */
export const KitchenHeader: React.FC<KitchenHeaderProps> = ({ onOutletPress, connection, connectionLabel, onMenuPress, muted }) => {
  const { activeOutlet, toggleOrderAcceptance, permissions } = useRestaurantAuth();
  const { width, fontScale } = useWindowDimensions();
  const roomy = width >= 650;
  // With very large text the outlet name gets a line of its own.
  const stacked = fontScale >= LARGE_TEXT && !roomy;
  const isOutletActive = activeOutlet?.isActive ?? false;
  const isAccepting = isOutletActive && (activeOutlet?.isAcceptingOrders ?? false);
  const canToggle = permissions.canToggleOrderAcceptance && isOutletActive;

  return (
    <View style={styles.block}>
      <View style={[styles.row, stacked && styles.rowStacked]}>
        <TouchableOpacity
          style={[styles.outlet, stacked && styles.outletStacked]}
          onPress={onOutletPress}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={`Active outlet: ${activeOutlet?.name || 'none'}. Change outlet`}
        >
          <View style={styles.nameRow}>
            <Text accessibilityRole="header" style={styles.name} numberOfLines={1}>{activeOutlet?.name || 'Select outlet'}</Text>
            <Ionicons name="chevron-down" size={16} color={colors.onPrimaryMuted} />
          </View>
          {connection ? (
            <View style={styles.nameRow} accessible accessibilityLabel={connectionLabel}>
              <View style={[styles.dot, { backgroundColor: DOTS[connection] }]} />
              <Text style={styles.sub} numberOfLines={1}>{connection}</Text>
            </View>
          ) : (
            <Text style={styles.sub} numberOfLines={1}>{activeOutlet?.restaurantName || 'Fleet24'}</Text>
          )}
        </TouchableOpacity>

        {activeOutlet && (
          <View style={[styles.intake, isAccepting ? styles.intakeOn : isOutletActive ? styles.intakePaused : styles.intakeOff]}>
            <Text style={[styles.intakeText, !isAccepting && isOutletActive && styles.intakeTextPaused, !isOutletActive && styles.intakeTextOff]} maxFontSizeMultiplier={1.3}>
              {!isOutletActive ? 'Not active' : isAccepting ? (roomy ? 'Accepting orders' : 'Accepting') : roomy ? 'Orders paused' : 'Paused'}
            </Text>
            <Switch
              accessibilityLabel="Accepting orders"
              value={isAccepting}
              disabled={!canToggle}
              onValueChange={(value) => toggleOrderAcceptance(value)}
              trackColor={{ false: colors.offline, true: colors.primary }}
              thumbColor={colors.textWhite}
            />
          </View>
        )}

        {onMenuPress && (
          <TouchableOpacity
            style={styles.menu}
            onPress={onMenuPress}
            accessibilityRole="button"
            accessibilityLabel={muted ? 'Alerts are muted. Sound and refresh' : 'Sound and refresh'}
          >
            <Ionicons name={muted ? 'volume-mute' : 'ellipsis-vertical'} size={20} color={muted ? colors.limeAccent : colors.textWhite} />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

const styles = appStyles({
  block: { backgroundColor: colors.surfaceDark, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  row: { width: '100%', maxWidth: 1600, minHeight: 48, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rowStacked: { flexWrap: 'wrap', justifyContent: 'space-between' },
  outlet: { flex: 1, minWidth: 0, minHeight: 48, justifyContent: 'center' },
  outletStacked: { flexGrow: 1, flexShrink: 0, flexBasis: '100%' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { color: colors.textWhite, fontSize: 18, lineHeight: 23, fontWeight: '800' },
  sub: { color: colors.onPrimaryMuted, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  intake: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: spacing.md, paddingRight: 6, borderRadius: borderRadius.full },
  intakeOn: { backgroundColor: colors.limeAccent },
  intakePaused: { backgroundColor: colors.warningSurface },
  intakeOff: { backgroundColor: colors.surfaceDarkElevated },
  intakeText: { color: colors.surfaceDark, fontSize: 14, fontWeight: '800' },
  intakeTextPaused: { color: colors.warningText },
  intakeTextOff: { color: colors.onPrimaryMuted },
  menu: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
});
