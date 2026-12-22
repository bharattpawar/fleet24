import React, { useState } from 'react';
import {
  ActivityIndicator, Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet,
  Text, TextInput, TouchableOpacity, View, useWindowDimensions,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../theme/tokens';

type Icon = React.ComponentProps<typeof Ionicons>['name'];
type Role = 'restaurant' | 'grocery' | 'rider';

/** Local to each Expo app so Metro never resolves a second copy of React. */
export function PartnerOnboarding({ role, title, description, children, onExit, exitLabel = 'Log out',
  disabled, scrollRef, reviewing = false }: {
  role: Role; title: string; description: string; children: React.ReactNode;
  onExit: () => void; exitLabel?: string; disabled?: boolean; reviewing?: boolean;
  scrollRef?: React.Ref<React.ComponentRef<typeof ScrollView>>;
}) {
  const wide = useWindowDimensions().width >= 1000;
  return <SafeAreaView style={ui.safe} edges={['top', 'bottom', 'left', 'right']}>
    <KeyboardAvoidingView style={ui.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" contentContainerStyle={[ui.page, wide && ui.pageWide]}>
        <View style={ui.topbar}>
          <View style={ui.brandRow}>
            <View style={ui.brandIcon}><Ionicons name={role === 'rider' ? 'bicycle' : role === 'grocery' ? 'basket' : 'restaurant'} size={22} color={colors.limeAccent} /></View>
            <View><Text style={ui.wordmark}>Fleet24</Text><Text style={ui.brandCaption}>{role === 'rider' ? 'DELIVERY PARTNER' : role === 'grocery' ? 'GROCERY PARTNER' : 'RESTAURANT PARTNER'}</Text></View>
          </View>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={exitLabel} disabled={disabled} onPress={onExit} style={ui.exitButton}>
            <Ionicons name={exitLabel === 'Back' ? 'arrow-back' : 'log-out-outline'} size={18} color={colors.primary} />
            <Text style={ui.exitText}>{exitLabel}</Text>
          </TouchableOpacity>
        </View>
        <View style={[ui.layout, wide && ui.layoutWide]}>
          <View style={[ui.hero, wide && ui.heroWide]}>
            <View style={ui.heroGlow} />
            <View style={ui.heroBadge}><View style={ui.heroDot} /><Text style={ui.heroBadgeText}>{reviewing ? 'YOUR PARTNER JOURNEY' : 'LET’S GET YOU STARTED'}</Text></View>
            <View style={[ui.heroIntro, wide && ui.heroIntroWide]}>
              <View style={ui.heroCopy}>
                <Text style={[ui.heroTitle, !wide && ui.heroTitleCompact]} accessibilityRole="header">{title}</Text>
                <Text style={ui.heroDescription}>{description}</Text>
              </View>
            <View style={[ui.artwork, !wide && ui.artworkCompact]}>
              <View style={[ui.artHalo, !wide && ui.artHaloCompact]} />
              <Image source={require('../../../assets/illustrations/startup/character-poster.webp')} resizeMode="contain" style={[ui.character, !wide && ui.characterCompact]} accessible={false} />
              {wide ? <View style={ui.artPill}><Ionicons name={role === 'rider' ? 'navigate-outline' : 'heart-outline'} size={14} color={colors.primary} /><Text style={ui.artPillText}>{role === 'rider' ? 'Good rides. Great deliveries.' : role === 'grocery' ? 'Packed with care. Close to home.' : 'Made with care. Served with joy.'}</Text></View> : null}
            </View>
            </View>
            <View style={ui.journey}>
              {['Your details', 'Team review', 'Go live'].map((step, i) => <View key={step} style={ui.journeyStep}>
                <View style={[ui.stepCircle, i === (reviewing ? 1 : 0) && ui.stepCircleActive]}>
                  {reviewing && i === 0 ? <Ionicons name="checkmark" size={13} color={colors.limeAccent} /> : <Text style={[ui.stepNumber, i === (reviewing ? 1 : 0) && ui.stepNumberActive]}>{i + 1}</Text>}
                </View>
                <Text style={ui.stepLabel}>{step}</Text>
              </View>)}
            </View>
          </View>
          <View style={[ui.formColumn, wide && ui.formColumnWide]}>{children}</View>
        </View>
        <View style={ui.pageFooter}><Ionicons name="shield-checkmark-outline" size={14} color={colors.textMuted} /><Text style={ui.footerText}>A little care. A great partnership.</Text></View>
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

export function OnboardingSection({ number, icon, title, description, children }: {
  number?: string; icon: Icon; title: string; description?: string; children: React.ReactNode;
}) {
  return <View style={ui.section}>
    <View style={ui.sectionHeading}>
      <View style={ui.sectionIcon}><Ionicons name={icon} size={21} color={colors.primary} /></View>
      <View style={ui.flex}><Text style={ui.sectionTitle} accessibilityRole="header">{title}</Text>{description ? <Text style={ui.sectionDescription}>{description}</Text> : null}</View>
      {number ? <Text style={ui.sectionNumber}>{number}</Text> : null}
    </View>
    <View style={ui.sectionBody}>{children}</View>
  </View>;
}

export function OnboardingField({ label, error, ...props }: TextInputProps & { label: string; error?: string }) {
  const [focused, setFocused] = useState(false);
  return <View style={ui.field}>
    <Text style={ui.label}>{label}</Text>
    <TextInput {...props} accessibilityLabel={props.accessibilityLabel ?? label}
      placeholderTextColor={colors.textMuted} autoCorrect={props.autoCorrect ?? false}
      style={[ui.input, focused && ui.inputFocused, error && ui.inputError, props.style]}
      onFocus={event => { setFocused(true); props.onFocus?.(event); }}
      onBlur={event => { setFocused(false); props.onBlur?.(event); }} />
    {error ? <Text accessibilityRole="alert" style={ui.errorText}>{error}</Text> : null}
  </View>;
}

export function OnboardingNotice({ children, error = false, icon = 'information-circle-outline' }: { children: React.ReactNode; error?: boolean; icon?: Icon }) {
  return <View style={[ui.notice, error && ui.noticeError]} accessibilityRole={error ? 'alert' : undefined}>
    <Ionicons name={error ? 'alert-circle-outline' : icon} size={19} color={error ? '#A73434' : colors.primary} />
    <Text style={[ui.noticeText, error && ui.noticeErrorText]}>{children}</Text>
  </View>;
}

export function OnboardingSubmit({ label, onPress, busy }: { label: string; onPress: () => void; busy?: boolean }) {
  return <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: Boolean(busy), busy: Boolean(busy) }}
    activeOpacity={0.85} onPress={onPress} disabled={busy} style={[ui.submit, busy && ui.disabled]}>
    {busy ? <ActivityIndicator color={colors.limeAccent} /> : <><Text style={ui.submitText}>{label}</Text><Ionicons name="arrow-forward" size={20} color={colors.limeAccent} /></>}
  </TouchableOpacity>;
}

export const ui = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F4F6EF' },
  flex: { flex: 1 },
  page: { padding: 16, paddingBottom: 30, width: '100%', maxWidth: 1240, alignSelf: 'center' },
  pageWide: { padding: 32 },
  topbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingBottom: 22 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  wordmark: { fontFamily: 'StartupBold', fontSize: 23, lineHeight: 27, letterSpacing: -0.8, color: colors.primary },
  brandCaption: { fontFamily: 'StartupBold', fontSize: 11, letterSpacing: 1.2, color: colors.textMuted, marginTop: 2 },
  exitButton: { minHeight: 44, paddingHorizontal: 12, flexDirection: 'row', gap: 7, alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 14, borderWidth: 1, borderColor: '#DFE6DA' },
  exitText: { fontFamily: 'StartupBold', fontSize: 12, color: colors.primary },
  layout: { gap: 20 },
  layoutWide: { flexDirection: 'row', alignItems: 'flex-start', gap: 28 },
  hero: { borderRadius: 28, padding: 24, backgroundColor: '#123E2D', overflow: 'hidden' },
  heroWide: { width: 350, padding: 28 },
  heroGlow: { position: 'absolute', width: 290, height: 290, borderRadius: 145, backgroundColor: '#1C4A35', top: -170, right: -110 },
  heroBadge: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 18 },
  heroDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.limeAccent },
  heroBadgeText: { fontFamily: 'StartupBold', fontSize: 11, letterSpacing: 1.4, color: colors.limeAccent },
  heroIntro: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  heroIntroWide: { flexDirection: 'column', alignItems: 'stretch' },
  heroCopy: { flex: 1, minWidth: 0 },
  heroTitle: { fontFamily: 'StartupBold', fontSize: 32, lineHeight: 38, letterSpacing: -1, color: '#FFFFFF' },
  heroTitleCompact: { fontSize: 25, lineHeight: 30, letterSpacing: -0.6 },
  heroDescription: { fontFamily: 'StartupRegular', fontSize: 13, lineHeight: 21, color: '#D0DEC9', marginTop: 12 },
  artwork: { height: 190, marginTop: 8, alignItems: 'center', justifyContent: 'center' },
  artworkCompact: { width: 95, height: 145, marginTop: 0 },
  artHalo: { width: 160, height: 160, borderRadius: 80, backgroundColor: '#28513A', position: 'absolute' },
  artHaloCompact: { width: 95, height: 95, borderRadius: 48 },
  character: { width: 205, height: 190 },
  characterCompact: { width: 104, height: 145 },
  artPill: { position: 'absolute', bottom: 0, backgroundColor: '#E8F1D8', borderRadius: 99, paddingHorizontal: 11, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 6 },
  artPillText: { fontFamily: 'StartupBold', fontSize: 11, color: colors.primary },
  journey: { marginTop: 22, paddingTop: 18, borderTopWidth: 1, borderTopColor: '#365A43', flexDirection: 'row', justifyContent: 'space-between', gap: 6 },
  journeyStep: { alignItems: 'center', flex: 1, gap: 7 },
  stepCircle: { height: 25, width: 25, borderRadius: 9, borderWidth: 1, borderColor: '#5B775C', alignItems: 'center', justifyContent: 'center' },
  stepCircleActive: { backgroundColor: colors.limeAccent, borderColor: colors.limeAccent },
  stepNumber: { fontFamily: 'StartupBold', color: '#C4D6BB', fontSize: 11 },
  stepNumberActive: { color: colors.primary },
  stepLabel: { fontFamily: 'StartupRegular', fontSize: 11, color: '#D7E4CF', textAlign: 'center' },
  formColumn: { gap: 16, minWidth: 0, width: '100%' },
  formColumnWide: { flex: 1, width: 'auto' },
  section: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8DC', borderRadius: 22, padding: 20 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  sectionIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: '#EDF3E6', justifyContent: 'center', alignItems: 'center' },
  sectionTitle: { fontFamily: 'StartupBold', fontSize: 17, lineHeight: 23, letterSpacing: -0.3, color: '#183E2D' },
  sectionDescription: { fontFamily: 'StartupRegular', fontSize: 11, lineHeight: 17, color: '#687561', marginTop: 2 },
  sectionNumber: { fontFamily: 'StartupBold', fontSize: 12, color: '#778570' },
  sectionBody: { marginTop: 16, gap: 14 },
  field: { minWidth: 0, gap: 7 },
  label: { fontFamily: 'StartupBold', fontSize: 12, lineHeight: 18, color: '#334932' },
  input: { minHeight: 52, borderWidth: 1, borderColor: '#DDE5D7', borderRadius: 13, paddingHorizontal: 14, paddingVertical: 13, backgroundColor: '#FAFCF7', fontFamily: 'StartupRegular', fontSize: 15, lineHeight: 22, color: '#203D2C' },
  inputFocused: { backgroundColor: '#FFFFFF', borderColor: colors.primary },
  inputError: { borderColor: '#B33D3D' },
  errorText: { fontFamily: 'StartupRegular', fontSize: 12, lineHeight: 18, color: '#A73434' },
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, backgroundColor: '#EAF1E2', padding: 15, borderRadius: 16 },
  noticeError: { backgroundColor: '#FFF0EE' },
  noticeText: { flex: 1, fontFamily: 'StartupRegular', fontSize: 12, lineHeight: 19, color: '#405837' },
  noticeErrorText: { color: '#A73434' },
  submit: { minHeight: 56, borderRadius: 16, backgroundColor: colors.primary, paddingHorizontal: 20, paddingVertical: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  submitText: { fontFamily: 'StartupBold', fontSize: 15, color: '#FFFFFF' },
  disabled: { opacity: 0.65 },
  submitHint: { fontFamily: 'StartupRegular', fontSize: 11, lineHeight: 18, textAlign: 'center', color: '#687561', paddingHorizontal: 12 },
  pageFooter: { paddingTop: 26, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  footerText: { fontFamily: 'StartupRegular', fontSize: 11, color: colors.textMuted },
  statusHeading: { fontFamily: 'StartupBold', fontSize: 23, lineHeight: 30, color: colors.primary, letterSpacing: -0.5 },
  body: { fontFamily: 'StartupRegular', fontSize: 14, lineHeight: 22, color: '#56654E' },
  statusIcon: { width: 62, height: 62, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EAF1E2', marginBottom: 16 },
  statusStep: { flexDirection: 'row', gap: 13, paddingVertical: 12, alignItems: 'flex-start' },
  statusStepIcon: { width: 30, height: 30, borderRadius: 11, backgroundColor: '#EDF3E6', justifyContent: 'center', alignItems: 'center' },
  statusStepTitle: { fontFamily: 'StartupBold', fontSize: 13, color: '#29452F', lineHeight: 20 },
  statusStepDetail: { fontFamily: 'StartupRegular', fontSize: 12, lineHeight: 19, color: '#687561', marginTop: 2 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 18, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#EEF2E9' },
  rowLabel: { fontFamily: 'StartupRegular', fontSize: 12, color: '#687561', flex: 1 },
  rowValue: { fontFamily: 'StartupBold', fontSize: 13, color: '#29452F', flex: 1, textAlign: 'right' },
});
