import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme/tokens';
import { appStyles } from '../theme/appStyles';

export function ScreenHeader({ title, subtitle, icon, onBack, action, children }: {
  title: string;
  subtitle?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onBack?: () => void;
  action?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <View style={styles.header}>
      <View style={styles.row}>
        {onBack ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Go back" onPress={onBack} style={styles.icon}><Ionicons name="arrow-back" size={24} color={colors.textPrimary} /></TouchableOpacity>
          : icon ? <View style={[styles.icon, styles.mark]}><Ionicons name={icon} size={22} color={colors.primary} /></View> : null}
        <View style={styles.copy}>
          <Text accessibilityRole="header" style={styles.title}>{title}</Text>
          {subtitle ? <Text style={styles.subtitle} numberOfLines={1}>{subtitle}</Text> : null}
        </View>
        {action}
      </View>
      {children}
    </View>
  );
}

const styles = appStyles({
  header: { paddingVertical: 8, gap: 12 },
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8 },
  icon: { width: 44, height: 44, marginLeft: -10, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  mark: { marginLeft: 0, backgroundColor: colors.surfaceGreen },
  copy: { flex: 1, minWidth: 0 },
  title: { color: colors.textPrimary, fontSize: 24, lineHeight: 30, fontWeight: '800', letterSpacing: -0.4 },
  subtitle: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
});
