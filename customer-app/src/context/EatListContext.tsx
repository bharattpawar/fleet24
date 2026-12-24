import React, { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "./AuthContext";
import { DishSaveTarget, EatListEntry, eatListApi } from "../api/eatList";
import { EatListEditor } from "../components/eat-list/EatListEditor";
import { EatListContext as Context, keyOf } from "./EatListState";
import { showToast } from "../components/ui/Toast";
import { success } from "../utils/haptics";

export function EatListProvider({
  children,
  onRequireAuth,
  onOpenList,
  authVisible,
}: {
  children: React.ReactNode;
  onRequireAuth: () => void;
  onOpenList: () => void;
  authVisible: boolean;
}) {
  const { user } = useAuth();
  const userId = user?.id;
  const currentUser = useRef(userId);
  const [revision, setRevision] = useState(0);
  const [membershipCache, setMembership] = useState<{ owner: string | undefined; entries: Record<string, string | null> }>({ owner: userId, entries: {} });
  const membership = membershipCache.owner === userId ? membershipCache.entries : {};
  const [editor, setEditor] = useState<{
    target: DishSaveTarget;
    entry?: EatListEntry;
    owner: string;
    /** A new one for every opening, so the form always starts fresh. */
    id: number;
  } | null>(null);
  /** Closing keeps the editor until its sheet has slid away. */
  const [editorOpen, setEditorOpen] = useState(false);
  const openings = useRef(0);
  const showEditor = useCallback((target: DishSaveTarget, owner: string, entry?: EatListEntry) => {
    openings.current += 1;
    setEditor({ target, entry, owner, id: openings.current });
    setEditorOpen(true);
  }, []);
  const pending = useRef<DishSaveTarget | null>(null);
  const queue = useRef(new Map<string, DishSaveTarget>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const generation = useRef(0);
  /* eslint-disable react-hooks/set-state-in-effect -- Auth is an external session; discard cached data and resume a guest save only after authentication. */
  useEffect(() => {
    currentUser.current = userId;
    generation.current++;
    setMembership({ owner: userId, entries: {} });
    setEditor(previous => previous?.owner === userId ? previous : null);
  }, [userId]);
  useEffect(() => {
    if (userId && pending.current) {
      showEditor(pending.current, userId);
      pending.current = null;
    } else if (!authVisible && !userId) pending.current = null;
  }, [userId, authVisible, showEditor]);
  /* eslint-enable react-hooks/set-state-in-effect */
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const requestMembership = useCallback(
    (target: DishSaveTarget) => {
      if (!userId) return;
      queue.current.set(keyOf(target), target);
      if (timer.current) return;
      timer.current = setTimeout(async () => {
        timer.current = null;
        const batch = [...queue.current.values()];
        queue.current.clear();
        const owner = currentUser.current;
        if (!owner) return;
        const version = generation.current;
        const groups = new Map<string, string[]>();
        batch.forEach((t) =>
          groups.set(t.outletId, [
            ...(groups.get(t.outletId) || []),
            t.menuItemId,
          ]),
        );
        const result: Record<string, string | null> = {};
        await Promise.all(
          [...groups].map(async ([outletId, ids]) => {
            for (let i = 0; i < ids.length; i += 100) {
              const chunk = ids.slice(i, i + 100);
              try {
                const rows = await eatListApi.membership(outletId, chunk);
                chunk.forEach((id) => {
                  result[`${outletId}:${id}`] =
                    rows.find((r) => r.menuItemId === id)?.id ?? null;
                });
              } catch {
                /* The editor retries membership before allowing a write. */
              }
            }
          }),
        );
        if (currentUser.current === owner && generation.current === version)
          setMembership((previous) => ({ owner, entries: Object.fromEntries(Object.entries({ ...(previous.owner === owner ? previous.entries : {}), ...result }).slice(-1000)) }));
      }, 60);
    },
    [userId],
  );
  const changed = useCallback(() => {
    generation.current++;
    setRevision((v) => v + 1);
    setMembership({ owner: currentUser.current, entries: {} });
  }, []);
  const open = useCallback(
    (target: DishSaveTarget, entry?: EatListEntry) => {
      if (!userId) {
        pending.current = target;
        onRequireAuth();
        return;
      }
      showEditor(target, userId, entry);
    },
    [userId, onRequireAuth, showEditor],
  );
  return (
    <Context.Provider
      value={{ revision, userId, membership, requestMembership, open, changed }}
    >
      {children}
      {editor && editor.owner === userId && (
        <EatListEditor
          key={editor.id}
          visible={editorOpen}
          target={editor.target}
          initialEntry={editor.entry}
          onClose={() => setEditorOpen(false)}
          onSaved={() => {
            if (currentUser.current !== editor.owner) return;
            changed();
            setEditorOpen(false);
            success();
            showToast({ message: "Saved to Eat List", action: { label: "View", onPress: onOpenList } });
          }}
        />
      )}
    </Context.Provider>
  );
}
