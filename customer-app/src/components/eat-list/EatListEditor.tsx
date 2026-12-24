import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { DishSaveTarget, EatListEntry, eatListApi } from "../../api/eatList";
import { borderRadius, colors, spacing } from "../../theme/tokens";
import { appStyles } from "../../theme/appStyles";
import {
  calendarDate,
  calendarDay,
  dayLabel,
  monthCells,
  planLabel,
} from "../../utils/eatList";
import { HomeImage } from "../home/HomeImage";
import { fallbackArt } from "../../utils/imageRef";
import { select, warn } from "../../utils/haptics";
import { Button } from "../Button";
import { BottomSheet } from "../ui/BottomSheet";

export function EatListEditor({
  target,
  initialEntry,
  visible = true,
  onClose,
  onSaved,
}: {
  target: DishSaveTarget;
  initialEntry?: EatListEntry;
  visible?: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [entry, setEntry] = useState(initialEntry);
  const [loading, setLoading] = useState(!initialEntry);
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState(initialEntry?.note || "");
  const [date, setDate] = useState(initialEntry?.plannedDate || "");
  const [time, setTime] = useState(initialEntry?.plannedTime || "");
  const [zone, setZone] = useState(
    initialEntry?.timeZone ||
      Intl.DateTimeFormat().resolvedOptions().timeZone ||
      "UTC",
  );
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [month, setMonth] = useState(
    initialEntry?.plannedDate
      ? calendarDay(initialEntry.plannedDate)
      : new Date(),
  );
  useEffect(() => {
    if (initialEntry) return;
    let active = true;
    (async () => {
      try {
        const found = await eatListApi.membership(target.outletId, [
          target.menuItemId,
        ]);
        const existing = found[0]
          ? await eatListApi.get(found[0].id)
          : undefined;
        if (!active) return;
        setEntry(existing);
        setNote(existing?.note || "");
        setDate(existing?.plannedDate || "");
        setTime(existing?.plannedTime || "");
        if (existing?.timeZone) setZone(existing.timeZone);
        if (existing?.plannedDate) setMonth(calendarDay(existing.plannedDate));
      } catch {
        if (active)
          setLoadError(
            "Couldn’t load this dish’s saved details. Please try again.",
          );
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [initialEntry, target.outletId, target.menuItemId, retry]);
  const selectDate = (value: string) => {
    select();
    setDate(value);
    setError("");
    if (!value) setTime("");
  };
  const save = async () => {
    if (saving || loading || loadError) return;
    if (time && (!date || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) {
      warn();
      setError(
        "Choose a day and enter a time like 19:30, or leave the time empty.",
      );
      return;
    }
    setSaving(true);
    setError("");
    try {
      const plan = {
        note: note.trim() || null,
        plannedDate: date || null,
        plannedTime: time || null,
        timeZone: date ? zone : null,
      };
      if (entry) await eatListApi.update(entry.id, plan);
      else await eatListApi.save(target, plan);
      onSaved();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Couldn’t save. Please try again.",
      );
    } finally {
      setSaving(false);
    }
  };
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const displayName = entry?.name || target.name;
  return (
    <BottomSheet
      visible={visible}
      title={entry ? "Edit your plan" : "Save to Eat List"}
      onClose={() => {
        if (!saving) onClose();
      }}
      footer={
        <Button
          title={entry ? "Save changes" : "Save to Eat List"}
          onPress={save}
          loading={saving}
          disabled={loading || Boolean(loadError)}
        />
      }
    >
            <View style={s.dish}>
              <View style={s.photo}>
                <HomeImage
                  source={entry?.imageUrl || target.imageUrl}
                  fallback={fallbackArt(displayName)}
                  alt={displayName}
                />
              </View>
              <View style={s.grow}>
                <Text style={s.dishName} numberOfLines={2}>
                  {displayName}
                </Text>
                <Text style={s.help}>{target.restaurantName}</Text>
              </View>
            </View>
            {loading ? (
              <View style={s.loading}>
                <ActivityIndicator color={colors.primary} />
                <Text style={s.help}>Checking your Eat List…</Text>
              </View>
            ) : loadError ? (
              <View style={s.errorBox}>
                <Text style={s.error}>{loadError}</Text>
                <Button
                  title="Try again"
                  onPress={() => {
                    setLoading(true);
                    setLoadError("");
                    setRetry((v) => v + 1);
                  }}
                />
              </View>
            ) : (
              <>
                <Text style={s.label}>When do you want to eat this?</Text>
                <View style={s.chips}>
                  {[
                    { value: "", label: "Someday" },
                    {
                      value: calendarDate(),
                      label: "Today",
                    },
                    {
                      value: calendarDate(tomorrow),
                      label: "Tomorrow",
                    },
                  ].map((option) => (
                    <TouchableOpacity
                      key={option.label}
                      accessibilityRole="button"
                      accessibilityLabel={option.label}
                      accessibilityState={{ selected: date === option.value }}
                      onPress={() => {
                        selectDate(option.value);
                        setCalendarOpen(false);
                      }}
                      style={[s.chip, date === option.value && s.chipActive]}
                    >
                      <Text
                        style={[
                          s.chipText,
                          date === option.value && s.chipTextActive,
                        ]}
                      >
                        {option.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <TouchableOpacity
                  style={s.dateButton}
                  accessibilityRole="button"
                  accessibilityLabel="Choose a date"
                  accessibilityState={{ expanded: calendarOpen }}
                  onPress={() => {
                    setCalendarOpen((v) => !v);
                    if (date) setMonth(calendarDay(date));
                  }}
                >
                  <Ionicons
                    name="calendar-outline"
                    color={colors.primary}
                    size={21}
                  />
                    <Text style={s.dateText}>
                      {date
                        ? `${dayLabel(date)} · ${calendarDay(date).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}`
                        : "Choose another day"}
                    </Text>
                  <Ionicons
                    name={calendarOpen ? "chevron-up" : "chevron-down"}
                    size={17}
                    color={colors.primary}
                  />
                </TouchableOpacity>
                {calendarOpen && (
                  <View style={s.calendar}>
                    <View style={s.monthRow}>
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel="Previous month"
                        style={s.monthArrow}
                        onPress={() =>
                          setMonth(
                            new Date(
                              month.getFullYear(),
                              month.getMonth() - 1,
                              1,
                            ),
                          )
                        }
                      >
                        <Ionicons
                          name="chevron-back"
                          size={20}
                          color={colors.primary}
                        />
                      </TouchableOpacity>
                      <Text style={s.month}>
                        {month.toLocaleDateString("en-IN", {
                          month: "long",
                          year: "numeric",
                        })}
                      </Text>
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel="Next month"
                        style={s.monthArrow}
                        onPress={() =>
                          setMonth(
                            new Date(
                              month.getFullYear(),
                              month.getMonth() + 1,
                              1,
                            ),
                          )
                        }
                      >
                        <Ionicons
                          name="chevron-forward"
                          size={20}
                          color={colors.primary}
                        />
                      </TouchableOpacity>
                    </View>
                    <View style={s.calendarGrid}>
                      {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
                        <View key={`day${i}`} style={s.cell}>
                          <Text style={s.weekday}>{d}</Text>
                        </View>
                      ))}
                      {monthCells(month).map((value, i) =>
                        value ? (
                          <TouchableOpacity
                            key={value}
                            accessibilityRole="button"
                            accessibilityLabel={`Plan for ${value}`}
                            accessibilityState={{ selected: date === value }}
                            style={s.cell}
                            onPress={() => {
                              selectDate(value);
                              setCalendarOpen(false);
                            }}
                          >
                            <View
                              style={[
                                s.day,
                                date === value && s.dayActive,
                                value === calendarDate() &&
                                  date !== value &&
                                  s.dayToday,
                              ]}
                            >
                              <Text
                                style={[
                                  s.dayText,
                                  date === value && s.chipTextActive,
                                ]}
                              >
                                {Number(value.slice(-2))}
                              </Text>
                            </View>
                          </TouchableOpacity>
                        ) : (
                          <View key={`blank${i}`} style={s.cell} />
                        ),
                      )}
                    </View>
                  </View>
                )}
                {Boolean(date) && (
                  <View style={s.timeBlock}>
                    <Text style={s.label}>
                      Time <Text style={s.optional}>(optional)</Text>
                    </Text>
                    <View style={s.timeInputRow}>
                      <Ionicons
                        name="time-outline"
                        size={20}
                        color={colors.primary}
                      />
                      <TextInput
                        accessibilityLabel="Planned time, 24 hour format"
                        placeholder="HH:mm, e.g. 19:30"
                        placeholderTextColor={colors.textMuted}
                        value={time}
                        onChangeText={setTime}
                        maxLength={5}
                        keyboardType="numbers-and-punctuation"
                        style={s.timeInput}
                      />
                      {Boolean(time) && (
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityLabel="Clear planned time"
                          onPress={() => setTime("")}
                          style={s.clear}
                        >
                          <Ionicons
                            name="close-circle"
                            size={18}
                            color={colors.textSecondary}
                          />
                        </TouchableOpacity>
                      )}
                    </View>
                    <View style={s.chips}>
                      {[
                        { label: "Breakfast", value: "09:00" },
                        { label: "Lunch", value: "13:00" },
                        { label: "Dinner", value: "20:00" },
                      ].map((o) => (
                        <TouchableOpacity
                          key={o.value}
                          accessibilityRole="button"
                          accessibilityLabel={o.label}
                          accessibilityState={{ selected: time === o.value }}
                          onPress={() => { select(); setTime(o.value); }}
                          style={[s.chip, time === o.value && s.chipActive]}
                        >
                          <Text style={[s.chipText, time === o.value && s.chipTextActive]}>{o.label}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <Text style={s.help}>
                      Time zone: {zone.replace(/_/g, " ")}. We don’t send a reminder.
                    </Text>
                  </View>
                )}
                <View style={s.noteHeading}>
                  <Text style={s.label}>Note</Text>
                  <Text style={s.help}>{note.length}/1,000</Text>
                </View>
                <TextInput
                  accessibilityLabel="Eat List note"
                  value={note}
                  onChangeText={setNote}
                  placeholder="Extra spicy? Share it with someone? Write it here…"
                  placeholderTextColor={colors.textMuted}
                  multiline
                  maxLength={1000}
                  style={s.noteInput}
                  textAlignVertical="top"
                />
                <View style={s.preview}>
                  <Ionicons name="bookmark" size={17} color={colors.primary} />
                  <Text style={s.previewText}>
                    {planLabel(date || null, time || null)}
                  </Text>
                </View>
                {entry && (
                  <Text style={s.help}>
                    First saved{" "}
                    {new Date(entry.createdAt).toLocaleString("en-IN", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                    . Editing keeps that date.
                  </Text>
                )}
              </>
            )}
            {Boolean(error) && (
              <Text style={s.error} accessibilityRole="alert">
                {error}
              </Text>
            )}
    </BottomSheet>
  );
}

const s = appStyles({
  dish: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginBottom: spacing.xl },
  grow: { flex: 1, minWidth: 0 },
  photo: { width: 64, height: 64, borderRadius: borderRadius.md, overflow: "hidden", backgroundColor: colors.surfaceMuted },
  dishName: { fontSize: 16, lineHeight: 21, fontWeight: "700", color: colors.textPrimary },
  help: { fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  loading: { paddingVertical: spacing.xxl, alignItems: "center", gap: spacing.sm },
  label: { fontSize: 14, lineHeight: 20, fontWeight: "600", color: colors.textPrimary },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginVertical: spacing.sm },
  chip: { minHeight: 44, justifyContent: "center", paddingHorizontal: spacing.lg, borderRadius: borderRadius.full, borderWidth: 1, borderColor: colors.controlBorder, backgroundColor: colors.surface },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 14, lineHeight: 20, fontWeight: "600", color: colors.textPrimary },
  chipTextActive: { color: colors.surface },
  dateButton: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.md, borderWidth: 1, borderColor: colors.controlBorder, borderRadius: borderRadius.md },
  dateText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: "600", color: colors.textPrimary },
  calendar: { marginTop: spacing.sm, padding: spacing.sm, backgroundColor: colors.surfaceMuted, borderRadius: borderRadius.lg },
  monthRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  month: { fontSize: 14, lineHeight: 20, fontWeight: "700", color: colors.textPrimary },
  monthArrow: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  calendarGrid: { flexDirection: "row", flexWrap: "wrap" },
  cell: { width: "14.2857%", height: 44, alignItems: "center", justifyContent: "center" },
  weekday: { fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  day: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: borderRadius.full },
  dayActive: { backgroundColor: colors.primary },
  dayToday: { backgroundColor: colors.limeAccent },
  dayText: { fontSize: 14, lineHeight: 20, fontWeight: "600", color: colors.textPrimary },
  timeBlock: { marginTop: spacing.xl },
  optional: { fontWeight: "400", color: colors.textSecondary },
  timeInputRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingLeft: spacing.md, borderWidth: 1, borderColor: colors.controlBorder, borderRadius: borderRadius.md, marginTop: spacing.xs },
  timeInput: { flex: 1, minHeight: 50, fontSize: 16, color: colors.textPrimary },
  clear: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  noteHeading: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: spacing.xl, marginBottom: spacing.xs },
  noteInput: { minHeight: 88, borderWidth: 1, borderColor: colors.controlBorder, borderRadius: borderRadius.md, padding: spacing.md, fontSize: 14, lineHeight: 20, color: colors.textPrimary },
  preview: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.md, marginVertical: spacing.md, backgroundColor: colors.surfaceLime, borderRadius: borderRadius.md },
  previewText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: "600", color: colors.textPrimary },
  errorBox: { gap: spacing.md },
  error: { fontSize: 14, lineHeight: 20, color: colors.error, marginTop: spacing.sm },
});
