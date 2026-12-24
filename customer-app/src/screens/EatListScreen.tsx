import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  EatListEntry,
  EatListMode,
  EatListPage,
  eatListApi,
} from "../api/eatList";
import { useAuth } from "../context/AuthContext";
import { useEatList } from "../context/EatListState";
import { borderRadius, colors, spacing } from "../theme/tokens";
import { appStyles } from "../theme/appStyles";
import {
  calendarDate,
  calendarDay,
  dayLabel,
  planLabel,
} from "../utils/eatList";
import { HomeImage } from "../components/home/HomeImage";
import { fallbackArt } from "../utils/imageRef";
import { VegBadge } from "../components/VegBadge";
import { Button } from "../components/Button";
import { ScreenHeader } from "../components/ScreenHeader";
import { confirm } from "../components/ui/ConfirmSheet";
import { Skeleton, SkeletonGroup } from "../components/ui/Skeleton";
import { cardPrice } from "../utils/money";
import { select } from "../utils/haptics";
import { ScreenEmptyState } from "../components/ScreenEmptyState";
import { OutletSummary } from "../components/RestaurantCard";

type Row =
  { key: string; title: string } | { key: string; cards: EatListEntry[] };
export function EatListScreen({
  onRequireAuth,
  onExploreFood,
  onSelectOutlet,
}: {
  onRequireAuth: () => void;
  onExploreFood: () => void;
  onSelectOutlet: (outlet: OutletSummary, dishId?: string) => void;
}) {
  const { user } = useAuth();
  const ctx = useEatList();
  const userId = user?.id;
  const [mode, setMode] = useState<EatListMode>("all");
  const [selectedDate, setSelectedDate] = useState("");
  const [page, setPage] = useState<EatListPage>({
    items: [],
    stats: { all: 0, planned: 0, someday: 0 },
    nextCursor: null,
  });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const version = useRef(0);
  const moreLock = useRef(false);
  const { width } = useWindowDimensions();
  const columns = width >= 960 ? 2 : 1;
  useEffect(() => {
    const current = ++version.current;
    const abort = new AbortController();
    moreLock.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset the async request lifecycle when its query or authenticated owner changes.
    setLoadingMore(false);
    if (!userId) {
      setPage({
        items: [],
        stats: { all: 0, planned: 0, someday: 0 },
        nextCursor: null,
      });
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    eatListApi
      .list(
        mode,
        mode === "planned" ? selectedDate : undefined,
        null,
        abort.signal,
      )
      .then((result) => {
        if (version.current === current) setPage(result);
      })
      .catch((e) => {
        if (!abort.signal.aborted && version.current === current) {
          setPage((p) => ({ ...p, items: [], nextCursor: null }));
          setError(
            e instanceof Error ? e.message : "Couldn’t load your Eat List.",
          );
        }
      })
      .finally(() => {
        if (version.current === current) setLoading(false);
      });
    return () => {
      abort.abort();
      version.current = current + 1;
    };
  }, [userId, mode, selectedDate, reload, ctx?.revision]);
  const loadMore = useCallback(async () => {
    if (!user || loading || moreLock.current || !page.nextCursor) return;
    const current = version.current;
    moreLock.current = true;
    setLoadingMore(true);
    setError("");
    try {
      const result = await eatListApi.list(
        mode,
        mode === "planned" ? selectedDate : undefined,
        page.nextCursor,
      );
      if (current === version.current)
        setPage((previous) => ({
          ...result,
          items: [
            ...previous.items,
            ...result.items.filter(
              (item) => !previous.items.some((old) => old.id === item.id),
            ),
          ],
        }));
    } catch (e) {
      if (current === version.current)
        setError(e instanceof Error ? e.message : "Couldn’t load more dishes.");
    } finally {
      if (current === version.current) {
        setLoadingMore(false);
        moreLock.current = false;
      }
    }
  }, [user, loading, page.nextCursor, mode, selectedDate]);
  const rows = useMemo(() => {
    const result: Row[] = [];
    let group = "";
    let cards: EatListEntry[] = [];
    page.items.forEach((item) => {
      // The selected filter can change before its asynchronous page arrives.
      if (mode === "planned" && (!item.plannedDate || (selectedDate && item.plannedDate !== selectedDate))) return;
      if (mode === "someday" && item.plannedDate) return;
      const nextGroup =
        mode === "planned"
          ? item.plannedDate!
          : calendarDate(new Date(item.createdAt));
      if (group !== nextGroup) {
        cards = [];
        group = nextGroup;
        result.push({
          key: `heading:${group}`,
          title: `${mode === "planned" ? "" : "Saved "}${dayLabel(group)}`,
        });
      }
      if (cards.length === 0 || cards.length >= columns) {
        cards = [];
        result.push({ key: item.id, cards });
      }
      cards.push(item);
    });
    return result;
  }, [page.items, mode, selectedDate, columns]);
  const days = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const date = new Date();
        date.setDate(date.getDate() + i);
        return calendarDate(date);
      }),
    [],
  );
  if (!user)
    return (
      <ScreenEmptyState
        eyebrow="EAT LIST"
        icon="bookmarks-outline"
        title="Save dishes for later"
        subtitle="Keep every dish you want to try, plan a day, and add a note. Sign in to keep your Eat List with you."
        action="Sign in"
        onPress={onRequireAuth}
      />
    );
  const showAll = () => {
    setMode("all");
    setSelectedDate("");
  };
  const header = (
    <View style={s.header}>
      <ScreenHeader
        title="Eat List"
        subtitle="Dishes to try, planned when you like"
        action={
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Find more dishes"
            onPress={onExploreFood}
            style={s.iconButton}
          >
            <Ionicons name="add" size={26} color={colors.primary} />
          </TouchableOpacity>
        }
      />
      <View
        style={s.chips}
        accessibilityRole="tablist"
        accessibilityLabel="Eat List filters"
      >
        {(
          [
            { id: "all", title: "All" },
            { id: "planned", title: "Planned" },
            { id: "someday", title: "Someday" },
          ] as const
        ).map((tab) => (
          <TouchableOpacity
            key={tab.id}
            accessibilityRole="tab"
            accessibilityLabel={tab.title}
            accessibilityState={{ selected: mode === tab.id }}
            onPress={() => {
              select();
              setMode(tab.id);
              setSelectedDate("");
            }}
            style={[s.chip, mode === tab.id && s.chipOn]}
          >
            <Text style={[s.chipText, mode === tab.id && s.chipTextOn]}>
              {`${tab.title} ${page.stats[tab.id]}`}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      {mode === "planned" && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={s.dates}
          contentContainerStyle={s.dateRow}
        >
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="All planned dates"
            accessibilityState={{ selected: !selectedDate }}
            onPress={() => setSelectedDate("")}
            style={[s.date, !selectedDate && s.dateOn]}
          >
            <Ionicons name="calendar-outline" size={20} color={colors.primary} />
            <Text style={s.dateSmall}>All days</Text>
          </TouchableOpacity>
          {days.map((date) => (
            <TouchableOpacity
              key={date}
              accessibilityRole="button"
              accessibilityLabel={`Show plans for ${date}`}
              accessibilityState={{ selected: selectedDate === date }}
              onPress={() => setSelectedDate(date)}
              style={[s.date, selectedDate === date && s.dateOn]}
            >
              <Text style={s.dateSmall}>
                {date === calendarDate()
                  ? "Today"
                  : calendarDay(date).toLocaleDateString("en-IN", {
                      weekday: "short",
                    })}
              </Text>
              <Text style={s.dateNumber}>{Number(date.slice(-2))}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}
      {loading && (
        <SkeletonGroup style={s.loading}>
          {[0, 1, 2].map((row) => (
            <Skeleton key={row} height={168} radius={borderRadius.lg} />
          ))}
        </SkeletonGroup>
      )}
    </View>
  );
  return (
    <View style={s.root}>
      <FlatList
        data={loading ? [] : rows}
        keyExtractor={(row) => row.key}
        contentContainerStyle={s.content}
        ListHeaderComponent={header}
        initialNumToRender={8}
        maxToRenderPerBatch={6}
        windowSize={5}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={loading && Boolean(page.items.length)}
            onRefresh={() => setReload((v) => v + 1)}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        renderItem={({ item }) =>
          "title" in item ? (
            <Text accessibilityRole="header" style={s.heading}>
              {item.title}
            </Text>
          ) : (
            <View style={s.cardRow}>
              {item.cards.map((entry) => (
                <View key={entry.id} style={s.grow}>
                  <EatListCard
                    entry={entry}
                    onOpen={() => {
                      if (entry.outlet)
                        onSelectOutlet(
                          entry.outlet,
                          entry.menuItemId || undefined,
                        );
                    }}
                  />
                </View>
              ))}
              {columns === 2 && item.cards.length === 1 && (
                <View style={s.grow} />
              )}
            </View>
          )
        }
        ListEmptyComponent={
          !loading && !error ? (
            <ScreenEmptyState
              compact
              icon={mode === "planned" ? "calendar-outline" : "bookmark-outline"}
              title={
                selectedDate
                  ? "Nothing planned for this day"
                  : mode === "planned"
                    ? "No dishes planned yet"
                    : mode === "someday"
                      ? "Nothing saved for someday"
                      : "Your Eat List is empty"
              }
              subtitle={
                selectedDate
                  ? "Pick another day, or add a day to one of your saved dishes."
                  : mode === "planned"
                    ? "Open a saved dish and choose a day. Your plans will line up here."
                    : "Tap the bookmark on any dish to keep it here. You can add a note and pick a day."
              }
              action={
                mode === "planned" && page.stats.all
                  ? "See all saved dishes"
                  : "Find dishes"
              }
              onPress={
                mode === "planned" && page.stats.all ? showAll : onExploreFood
              }
            />
          ) : undefined
        }
        ListFooterComponent={
          <View style={s.footer}>
            {Boolean(error) && (
              <>
                <Text accessibilityRole="alert" style={s.error}>
                  {error}
                </Text>
                <Button
                  title="Try again"
                  variant="secondary"
                  onPress={() =>
                    page.items.length ? loadMore() : setReload((v) => v + 1)
                  }
                />
              </>
            )}
            {!loading && page.nextCursor && (
              <TouchableOpacity
                accessibilityRole="button"
                onPress={loadMore}
                disabled={loadingMore}
                style={s.more}
              >
                {loadingMore ? (
                  <ActivityIndicator color={colors.primary} />
                ) : (
                  <Text style={s.link}>Load more cravings</Text>
                )}
              </TouchableOpacity>
            )}
          </View>
        }
      />
    </View>
  );
}

function EatListCard({
  entry,
  onOpen,
}: {
  entry: EatListEntry;
  onOpen: () => void;
}) {
  const ctx = useEatList();
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState("");
  const edit = () =>
    ctx?.open(
      {
        outletId: entry.outletId || "",
        menuItemId: entry.menuItemId || "",
        name: entry.name,
        restaurantName: entry.restaurantName,
        imageUrl: entry.imageUrl,
      },
      entry,
    );
  const remove = () =>
    confirm({
      title: "Remove this dish?",
      message: `${entry.name} and its note will be removed from your Eat List.`,
      confirmLabel: "Remove",
      cancelLabel: "Keep it",
      destructive: true,
      onConfirm: async () => {
        setRemoving(true);
        setError("");
        try {
          await eatListApi.remove(entry.id);
          ctx?.changed();
        } catch (e) {
          setError(
            e instanceof Error ? e.message : "Couldn’t remove this dish.",
          );
          setRemoving(false);
        }
      },
    });
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <View style={s.card}>
      <View style={s.dish}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`View ${entry.name}`}
          onPress={onOpen}
          disabled={!entry.canOpenMenu}
          style={s.photo}
        >
          <HomeImage
            source={entry.imageUrl}
            fallback={fallbackArt(entry.name)}
            alt={entry.name}
          />
        </TouchableOpacity>
        <View style={s.grow}>
          <VegBadge isVeg={entry.isVeg} size={14} />
          <Text style={s.name} numberOfLines={2}>
            {entry.name}
          </Text>
          <Text style={s.small} numberOfLines={1}>
            {entry.restaurantName}
          </Text>
          <Text style={s.price}>
            {cardPrice(entry.price)}
            {!entry.canOpenMenu && <Text style={s.small}> when saved</Text>}
          </Text>
        </View>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`Remove ${entry.name} from Eat List`}
          disabled={removing}
          onPress={remove}
          style={[s.iconButton, s.remove]}
        >
          {removing ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Ionicons name="close" size={20} color={colors.textSecondary} />
          )}
        </TouchableOpacity>
      </View>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`Edit plan for ${entry.name}`}
        onPress={edit}
        style={[s.plan, Boolean(entry.plannedDate) && s.planned]}
      >
        <Ionicons
          name={entry.plannedDate ? "calendar-outline" : "bookmark-outline"}
          size={20}
          color={colors.primary}
        />
        <View style={s.grow}>
          <Text style={s.planText}>
            {planLabel(entry.plannedDate, entry.plannedTime)}
          </Text>
          {entry.timeZone && entry.timeZone !== deviceZone && (
            <Text style={s.small}>{entry.timeZone.replace(/_/g, " ")}</Text>
          )}
          {entry.note ? <Text style={s.note}>{entry.note}</Text> : null}
        </View>
        <Text style={s.link}>Edit</Text>
      </TouchableOpacity>
      {!entry.isAvailable && (
        <Text style={s.unavailable}>
          {entry.canOpenMenu
            ? "Not available to order right now. Your plan is safe."
            : "No longer on the menu. Your saved details are safe."}
        </Text>
      )}
      {entry.canOpenMenu && (
        <Button title="View dish" variant="secondary" size="sm" onPress={onOpen} />
      )}
      {Boolean(error) && (
        <Text style={s.error} accessibilityRole="alert">
          {error}
        </Text>
      )}
    </View>
  );
}

const s = appStyles({
  root: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, flexGrow: 1 },
  header: { gap: spacing.md },
  grow: { flex: 1, minWidth: 0 },
  iconButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  small: { fontSize: 12, lineHeight: 17, fontWeight: "400", color: colors.textSecondary },
  link: { fontSize: 14, lineHeight: 20, fontWeight: "600", color: colors.primary },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: { minHeight: 44, justifyContent: "center", paddingHorizontal: spacing.lg, borderRadius: borderRadius.full, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 14, lineHeight: 20, fontWeight: "600", color: colors.textPrimary },
  chipTextOn: { color: colors.surface },
  dates: { marginHorizontal: -spacing.lg },
  dateRow: { gap: spacing.sm, paddingHorizontal: spacing.lg },
  date: { minWidth: 64, minHeight: 64, padding: spacing.sm, gap: 2, alignItems: "center", justifyContent: "center", borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  dateOn: { backgroundColor: colors.surfaceLime, borderColor: colors.primary },
  dateSmall: { fontSize: 12, lineHeight: 17, color: colors.textPrimary },
  dateNumber: { fontSize: 20, lineHeight: 26, fontWeight: "800", color: colors.primary },
  loading: { gap: spacing.md },
  heading: { paddingTop: spacing.xl, paddingBottom: spacing.sm, fontSize: 16, lineHeight: 21, fontWeight: "700", color: colors.textPrimary },
  cardRow: { flexDirection: "row", gap: spacing.lg, paddingBottom: spacing.md },
  card: { flex: 1, padding: spacing.lg, gap: spacing.md, backgroundColor: colors.surface, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border },
  dish: { flexDirection: "row", gap: spacing.md },
  photo: { width: 88, height: 88, borderRadius: borderRadius.md, overflow: "hidden", backgroundColor: colors.surfaceMuted },
  name: { marginTop: spacing.xs, fontSize: 16, lineHeight: 21, fontWeight: "700", color: colors.textPrimary },
  price: { marginTop: spacing.xs, fontSize: 14, lineHeight: 20, fontWeight: "700", color: colors.textPrimary },
  remove: { marginTop: -10, marginRight: -10 },
  plan: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.md, borderRadius: borderRadius.md, backgroundColor: colors.surfaceMuted },
  planned: { backgroundColor: colors.surfaceLime },
  planText: { fontSize: 14, lineHeight: 20, fontWeight: "600", color: colors.textPrimary },
  note: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  unavailable: { fontSize: 12, lineHeight: 17, color: colors.warningText },
  error: { fontSize: 14, lineHeight: 20, color: colors.error },
  footer: { paddingVertical: spacing.sm, gap: spacing.md },
  more: { minHeight: 48, alignItems: "center", justifyContent: "center" },
});
