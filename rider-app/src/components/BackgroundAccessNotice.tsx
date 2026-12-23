import React, { useEffect, useState } from 'react';
import { AppState, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme/tokens';
import { appStyles } from '../theme/appStyles';
import { riderBubble } from '../services/riderBubble';

/** Asks an online rider to allow the floating button; gone once it is allowed. */
export function BackgroundAccessNotice({ inset = false }: { /** Adds the screen margin where the parent has none. */ inset?: boolean }) {
  const [isAllowed, setIsAllowed] = useState(() => riderBubble.hasPermission());

  // The permission is given on a phone settings page, so check again when the rider comes back.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setIsAllowed(riderBubble.hasPermission());
    });
    return () => subscription.remove();
  }, []);

  if (!riderBubble.isSupported || isAllowed) return null;

  return (
    <View style={[styles.notice, inset && styles.inset]}>
      <Ionicons name="navigate-circle-outline" size={22} color={colors.accentDark} />
      <View style={styles.copy}>
        <Text style={styles.title}>Keep your location on in other apps</Text>
        <Text style={styles.text}>
          Your phone may stop Fleet24 when you open Maps or take a call. Allow “Display over other apps” to prevent this.
        </Text>
      </View>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Allow display over other apps"
        activeOpacity={0.85}
        onPress={riderBubble.openPermissionSettings}
        style={styles.button}
      >
        <Text style={styles.buttonText}>Allow</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = appStyles({
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.accentLight },
  inset: { marginHorizontal: 12, marginTop: 10 },
  copy: { flex: 1, minWidth: 0 },
  title: { fontSize: 14, fontWeight: '800', color: colors.textPrimary },
  text: { fontSize: 12, lineHeight: 17, color: colors.textSecondary, marginTop: 2 },
  button: { minHeight: 44, paddingHorizontal: 16, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  buttonText: { fontSize: 14, fontWeight: '800', color: colors.textWhite },
});
