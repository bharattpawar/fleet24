import React, { useEffect, useRef, useState } from "react";
import { Animated, Text, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { DishSaveTarget } from "../../api/eatList";
import { useEatList, keyOf } from "../../context/EatListState";
import { motion, useReducedMotion } from "../../theme/motion";
import { borderRadius, colors, spacing } from "../../theme/tokens";
import { appStyles } from "../../theme/appStyles";
/** Mounted buttons batch visible dish membership by outlet instead of loading every saved ID. */
export function SaveDishButton({
  target,
  compact = false,
  onOpen,
}: {
  target: DishSaveTarget;
  compact?: boolean;
  /** Called as the editor opens, for a sheet that has to make room for it. */
  onOpen?: () => void;
}) {
  const ctx = useEatList();
  const request = ctx?.requestMembership;
  const revision = ctx?.revision;
  const { outletId, menuItemId, name, restaurantName, imageUrl } = target;
  useEffect(() => {
    request?.({ outletId, menuItemId, name, restaurantName, imageUrl });
  }, [request, revision, outletId, menuItemId, name, restaurantName, imageUrl]);
  const known = ctx?.membership[keyOf(target)];
  const saved = Boolean(known);
  const reduced = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  /** Pops only when this dish was known not to be saved, never when the page fills in. */
  const wasUnsaved = useRef(false);
  useEffect(() => {
    if (known === undefined) return;
    const justSaved = saved && wasUnsaved.current;
    wasUnsaved.current = !saved;
    if (!justSaved || reduced) return;
    scale.setValue(0.6);
    Animated.spring(scale, { toValue: 1, ...motion.spring.bouncy, useNativeDriver: motion.native }).start();
  }, [known, saved, reduced, scale]);
  if (!ctx) return null;
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityState={{ selected: saved }}
      accessibilityLabel={`${saved ? "Edit" : "Save"} ${name} ${saved ? "in" : "to"} Eat List`}
      style={[s.save, compact && s.compact, saved && s.saved]}
      onPress={(event) => {
        event.stopPropagation();
        onOpen?.();
        ctx.open(target);
      }}
      activeOpacity={0.8}
      hitSlop={4}
    >
      <Animated.View style={{ transform: [{ scale }] }}>
        <Ionicons
          name={saved ? "bookmark" : "bookmark-outline"}
          color={colors.primary}
          size={18}
        />
      </Animated.View>
      {!compact && (
        <Text style={s.saveText}>{saved ? "Saved" : "Eat List"}</Text>
      )}
    </TouchableOpacity>
  );
}

const s = appStyles({
  save: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    flexDirection: "row",
    gap: 5,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  compact: {
    minHeight: 44,
    width: 44,
    paddingHorizontal: 0,
    backgroundColor: colors.surface,
  },
  saved: { backgroundColor: colors.surfaceLime },
  saveText: { fontSize: 12, fontWeight: "700", color: colors.primary },
});
