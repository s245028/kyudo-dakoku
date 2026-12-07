import { isLineupStale, type GroupSize, type Lineup, type LineupPart } from '@kyudo/core';
import { useState } from 'react';
import {
  readLineupDraft,
  readLineupHistory,
  writeLineupDraft,
  writeLineupHistory,
  type LineupDraft,
  type LineupHistoryEntry,
} from '../../lib/lineupDraft.ts';
import type { SavedLineup } from '../../lib/lineupQueries.ts';

/** 戻せる操作の数 */
const HISTORY_LIMIT = 30;

type Params = {
  date: string;
  parts: LineupPart[];
  /** サーバーに保存してある立ち順 */
  lineups: SavedLineup[];
};

/**
 * 保存していない編集（下書き）と、戻せる操作の履歴。
 * 端末に残すので、ほかの画面を見ても消えない。
 */
export function useLineupDrafts({ date, parts, lineups }: Params) {
  const [edited, setEdited] = useState<Partial<Record<LineupPart, LineupDraft | null>>>(() =>
    Object.fromEntries(parts.map((part) => [part, readLineupDraft(date, part)])),
  );
  const [history, setHistory] = useState<LineupHistoryEntry[]>(() => readLineupHistory(date));

  const savedOf = (part: LineupPart) => lineups.find((lineup) => lineup.part === part) ?? null;
  const draftOf = (part: LineupPart): Lineup | null => edited[part]?.lineup ?? savedOf(part);
  const isDirty = (part: LineupPart) => Boolean(edited[part]);
  const dirtyParts = parts.filter(isDirty);
  const draftParts = parts.filter((part) => draftOf(part));
  /** 編集を始めたあとに、ほかの人が保存し直した */
  const staleOf = (part: LineupPart) => {
    const draft = edited[part];
    return Boolean(draft) && isLineupStale(draft!.base, savedOf(part)?.updatedAt ?? null);
  };

  const keep = (part: LineupPart, next: LineupDraft | null) => {
    setEdited((before) => ({ ...before, [part]: next }));
    writeLineupDraft(date, part, next);
  };
  const keepHistory = (next: LineupHistoryEntry[]) => {
    setHistory(next);
    writeLineupHistory(date, next);
  };

  /** 区分ごとの新しい内容をまとめて反映し、戻せるように直前の内容を残す */
  function apply(changes: Partial<Record<LineupPart, Lineup>>, groupSize: GroupSize) {
    const entry: LineupHistoryEntry = {};
    for (const part of Object.keys(changes) as LineupPart[]) {
      entry[part] = edited[part]?.lineup ?? null;
      keep(part, {
        lineup: changes[part]!,
        base: edited[part] ? edited[part].base : (savedOf(part)?.updatedAt ?? null),
        groupSize,
      });
    }
    keepHistory([...history, entry].slice(-HISTORY_LIMIT));
  }

  /** 直前の操作の前に戻す。最初の操作より前は、保存した内容になる。戻したときだけ true */
  function undo(): boolean {
    const previous = history.at(-1);
    if (!previous) return false;
    for (const part of Object.keys(previous) as LineupPart[]) {
      const lineup = previous[part];
      const current = edited[part];
      keep(part, lineup && current ? { ...current, lineup } : null);
    }
    keepHistory(history.slice(0, -1));
    return true;
  }

  const discardAll = () => {
    for (const part of dirtyParts) keep(part, null);
    keepHistory([]);
  };

  return {
    edited,
    history,
    savedOf,
    draftOf,
    isDirty,
    dirtyParts,
    draftParts,
    staleOf,
    keep,
    keepHistory,
    apply,
    undo,
    discardAll,
  };
}
