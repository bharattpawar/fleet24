import React from 'react';
import { View, Text, TouchableOpacity, Image } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing } from '../theme/tokens';
import { appStyles } from '../theme/appStyles';

interface RiderHeaderProps {
  serviceArea: string;
  profileImageUrl?: string | null;
  onProfilePress?: () => void;
}

export function RiderHeader({ serviceArea, profileImageUrl, onProfilePress }: RiderHeaderProps) {
  return (
    <View style={styles.header}>
      <View style={styles.copy}>
        <Text accessibilityRole="header" style={styles.title}>Fleet24 <Text style={styles.rider}>Rider</Text></Text>
        <Text style={styles.area} numberOfLines={1}>{serviceArea}</Text>
      </View>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Open account" onPress={onProfilePress} style={styles.profile}>
        {profileImageUrl ? <Image source={{ uri: profileImageUrl }} style={styles.avatar} /> :
          <Ionicons name="person-outline" size={24} color={colors.primary} />}
      </TouchableOpacity>
    </View>
  );
}

const styles = appStyles({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  copy: { flex: 1, minWidth: 0 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '800', color: colors.primary, letterSpacing: -0.5 },
  rider: { fontSize: 18, fontWeight: '800' },
  area: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.textSecondary },
  profile: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  avatar: { width: '100%', height: '100%' },
});
