import React, { useCallback, useEffect, useState } from 'react';
import { Switch, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { restaurantApi } from '../../api/restaurantApi';
import { appStyles } from '../../theme/appStyles';
import { borderRadius, colors, spacing } from '../../theme/tokens';
import { OperatingHour, OperatingOutlet } from '../../types';
import { copyToAllDays, dayError, DAYS_OF_WEEK, defaultSchedule, displayTime, sameTime, timeOptions, toHoursPayload } from '../../utils/hours';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { FormSheet } from '../ui/FormSheet';
import { Skeleton, SkeletonGroup } from '../ui/Skeleton';
import { StateView } from '../ui/StateView';

const OPTION_HEIGHT = 48;

interface HoursSheetProps {
  visible: boolean;
  outlet: OperatingOutlet;
  canEdit: boolean;
  onClose: () => void;
  onSaved: () => void;
}

type Loaded = { state: 'loading' | 'failed' } | { state: 'ready'; saved: OperatingHour[]; isNew: boolean };

/** The week of one outlet. Give it a new `key` each time it opens. */
export function HoursSheet({ visible, outlet, canEdit, onClose, onSaved }: HoursSheetProps) {
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });
  const [schedule, setSchedule] = useState<OperatingHour[]>([]);
  /** "Copy to all days" sits under the day that was changed last. */
  const [lastDay, setLastDay] = useState<number>();
  const [picking, setPicking] = useState<{ day: number; kind: 'open' | 'close' } | null>(null);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    setLoaded({ state: 'loading' });
    try {
      const data = await restaurantApi.getOperatingHours(outlet.id);
      const isNew = !Array.isArray(data) || data.length === 0;
      const saved: OperatingHour[] = isNew ? defaultSchedule() : data;
      setSchedule(saved);
      setLastDay(saved[0].dayOfWeek);
      setLoaded({ state: 'ready', saved, isNew });
    } catch {
      setLoaded({ state: 'failed' });
    }
  }, [outlet.id]);

  useEffect(() => {
    load();
  }, [load]);

  const change = (dayOfWeek: number, next: Partial<OperatingHour>) => {
    setSchedule((all) => all.map((day) => (day.dayOfWeek === dayOfWeek ? { ...day, ...next } : day)));
    setLastDay(dayOfWeek);
    setError(undefined);
  };

  const save = async () => {
    if (saving) return;
    if (schedule.some(dayError)) {
      setError('Check the days marked in red.');
      return;
    }
    setError(undefined);
    setSaving(true);
    try {
      await restaurantApi.saveOperatingHours(outlet.id, toHoursPayload(schedule));
      onSaved();
    } catch (err: any) {
      setError(err?.message || 'Could not save the hours. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const ready = loaded.state === 'ready';
  const isNew = loaded.state === 'ready' && loaded.isNew;
  const dirty = loaded.state === 'ready' && JSON.stringify(toHoursPayload(schedule)) !== JSON.stringify(toHoursPayload(loaded.saved));
  const pickedDay = schedule.find((day) => day.dayOfWeek === picking?.day);

  return (
    <FormSheet
      visible={visible}
      title={`Hours, ${outlet.name}`}
      dirty={dirty}
      busy={saving}
      onClose={onClose}
      full
      footer={ready && canEdit ? (
        <>
          {error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
          <Button title="Save hours" loading={saving} disabled={!dirty && !isNew} onPress={save} />
        </>
      ) : null}
    >
      {loaded.state === 'loading' ? (
        <SkeletonGroup style={styles.list}>
          {DAYS_OF_WEEK.map((day) => <Skeleton key={day} height={104} radius={borderRadius.lg} />)}
        </SkeletonGroup>
      ) : loaded.state === 'failed' ? (
        <StateView compact tone="error" icon="cloud-offline-outline" title="Could not load the hours" message="Check your network and try again." actionLabel="Try again" onAction={load} />
      ) : (
        <View style={styles.list}>
          {isNew && <Text style={styles.hint}>No hours are saved yet. These are only a start.</Text>}
          {schedule.map((day) => {
            const name = DAYS_OF_WEEK[day.dayOfWeek];
            const wrong = dayError(day);
            const time = (kind: 'open' | 'close') => {
              const value = displayTime(kind === 'open' ? day.openTime : day.closeTime);
              return (
                <TouchableOpacity
                  style={[styles.time, Boolean(wrong) && styles.timeWrong, !canEdit && styles.timeFixed]}
                  disabled={!canEdit}
                  onPress={() => {
                    setPicking({ day: day.dayOfWeek, kind });
                    setPickerVisible(true);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${name}, ${kind === 'open' ? 'opens' : 'closes'} at ${value}`}
                >
                  <Text style={styles.timeLabel}>{kind === 'open' ? 'Opens' : 'Closes'}</Text>
                  <Text style={styles.timeValue}>{value}</Text>
                </TouchableOpacity>
              );
            };
            return (
              <View key={day.dayOfWeek} style={styles.day}>
                <View style={styles.dayTop}>
                  <Text style={styles.dayName}>{name}</Text>
                  <Text style={styles.dayState}>{day.isClosed ? 'Closed' : 'Open'}</Text>
                  {canEdit && (
                    <Switch
                      accessibilityLabel={`Open on ${name}`}
                      value={!day.isClosed}
                      onValueChange={(open) => change(day.dayOfWeek, { isClosed: !open })}
                      trackColor={{ false: colors.offline, true: colors.primary }}
                      thumbColor={colors.textWhite}
                    />
                  )}
                </View>
                {!day.isClosed && <View style={styles.times}>{time('open')}{time('close')}</View>}
                {wrong && <Text style={styles.error} accessibilityRole="alert">{wrong}</Text>}
                {canEdit && !day.isClosed && !wrong && day.dayOfWeek === lastDay && (
                  <TouchableOpacity style={styles.copy} onPress={() => setSchedule((all) => copyToAllDays(all, day))} accessibilityRole="button" accessibilityLabel={`Copy ${name} to all days`}>
                    <Ionicons name="copy-outline" size={18} color={colors.primary} />
                    <Text style={styles.copyText}>Copy to all days</Text>
                  </TouchableOpacity>
                )}
              </View>
            );
          })}
        </View>
      )}

      {picking && pickedDay && (
        <TimeSheet
          visible={pickerVisible}
          title={`${DAYS_OF_WEEK[picking.day]}, ${picking.kind === 'open' ? 'opens at' : 'closes at'}`}
          kind={picking.kind}
          value={picking.kind === 'open' ? pickedDay.openTime : pickedDay.closeTime}
          onPick={(time) => {
            change(picking.day, picking.kind === 'open' ? { openTime: time } : { closeTime: time });
            setPickerVisible(false);
          }}
          onClose={() => setPickerVisible(false)}
        />
      )}
    </FormSheet>
  );
}

function TimeSheet({ visible, title, kind, value, onPick, onClose }: {
  visible: boolean;
  title: string;
  kind: 'open' | 'close';
  value: string;
  onPick: (time: string) => void;
  onClose: () => void;
}) {
  const options = timeOptions(kind, value);
  const selected = options.findIndex((time) => sameTime(time, value));
  return (
    // Two rows stay above the current time, so it is clear there is more in both directions.
    <BottomSheet visible={visible} title={title} onClose={onClose} startAt={Math.max(0, selected - 2) * OPTION_HEIGHT}>
      {options.map((time, index) => (
        <TouchableOpacity key={time} style={styles.option} onPress={() => onPick(time)} accessibilityRole="radio" accessibilityState={{ checked: index === selected }}>
          <Text style={[styles.optionText, index === selected && styles.optionSelected]}>{displayTime(time)}</Text>
          {index === selected && <Ionicons name="checkmark" size={22} color={colors.primary} />}
        </TouchableOpacity>
      ))}
    </BottomSheet>
  );
}

const styles = appStyles({
  list: { gap: spacing.md, paddingBottom: spacing.sm },
  hint: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  day: { gap: spacing.sm, padding: spacing.md, borderWidth: 1, borderColor: colors.border, borderRadius: borderRadius.lg },
  dayTop: { minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dayName: { flex: 1, fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.textPrimary },
  dayState: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textSecondary },
  times: { flexDirection: 'row', gap: spacing.sm },
  time: { flex: 1, minHeight: 56, justifyContent: 'center', paddingHorizontal: spacing.md, borderWidth: 1, borderColor: colors.controlBorder, borderRadius: borderRadius.md, backgroundColor: colors.surface },
  timeWrong: { borderColor: colors.rejected },
  timeFixed: { borderColor: colors.border, backgroundColor: colors.background },
  timeLabel: { fontSize: 12, lineHeight: 16, color: colors.textSecondary },
  timeValue: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.textPrimary },
  copy: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  copyText: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.primary },
  error: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.rejectedDark },
  option: { height: OPTION_HEIGHT, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  optionText: { fontSize: 16, lineHeight: 22, color: colors.textPrimary },
  optionSelected: { fontWeight: '800', color: colors.primary },
});
