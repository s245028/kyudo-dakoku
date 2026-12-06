import type { OfficerSection, OpenTarget } from '@kyudo/core';
import { useEffect, useState } from 'react';
import type { TabId } from '../components/tabs.ts';
import type { MenuLevel } from '../features/officer/OfficerMenu.tsx';
import { firstSection, isTournamentSection } from '../features/officer/sections.ts';
import { initialOpenTarget, onOpenRequest } from './openRequest.ts';

/** 下のタブか、左上の3本線から開く役職の画面 */
export type ViewId = TabId | 'officer';

/** 通知の指定に当たる画面と、役職の画面の項目 */
const DESTINATIONS: Record<OpenTarget, { view: ViewId; section?: OfficerSection }> = {
  notices: { view: 'officer', section: 'notices' },
  members: { view: 'officer', section: 'roster' },
  penalties: { view: 'officer', section: 'penalties' },
  me: { view: 'me' },
  scan: { view: 'scan' },
};

/**
 * 開いている画面と、役職の画面の項目と一覧。通知を押して開いたら、その画面にする。
 * `allowed` はその人が開ける項目。
 */
export function useOfficerNavigation(
  initialView: ViewId,
  allowed: readonly OfficerSection[],
  pending: { notices: number; members: number },
) {
  const initial = initialOpenTarget && DESTINATIONS[initialOpenTarget];
  const [view, setView] = useState<ViewId>(initial?.view ?? initialView);
  const [section, setSection] = useState<OfficerSection | null>(initial?.section ?? null);
  const [menuOpen, setMenuOpen] = useState(false);
  /** 一覧の段。項目を開いたあとは、その項目の段から開き直す */
  const [menuLevel, setMenuLevel] = useState<MenuLevel>('top');
  /** タブや通知で画面を開き直した回数。設定を閉じるのに使う */
  const [visit, setVisit] = useState(0);

  useEffect(
    () =>
      onOpenRequest((target) => {
        const next = DESTINATIONS[target];
        setView(next.view);
        if (next.section) setSection(next.section);
        setMenuOpen(false);
        setVisit((count) => count + 1);
      }),
    [],
  );

  return {
    view,
    // 役職が変わって開けなくなった項目は、出さない
    section: section && allowed.includes(section) ? section : firstSection(allowed, pending),
    menuOpen,
    menuLevel,
    setMenuLevel,
    /** 一覧を開く。いま開いている項目が2段目のものなら、はじめから2段目を出す */
    openMenu: (at?: MenuLevel) => {
      const current = section && allowed.includes(section) ? section : null;
      setMenuLevel(
        at ??
          (view === 'officer' && current && isTournamentSection(current) ? 'tournament' : 'top'),
      );
      setMenuOpen(true);
    },
    setMenuOpen,
    visit,
    select: (next: ViewId) => {
      setMenuOpen(false);
      setVisit((count) => count + 1);
      setView(next);
    },
    /** 役職の画面の項目を開く */
    openSection: (next: OfficerSection) => {
      setMenuOpen(false);
      setVisit((count) => count + 1);
      setSection(next);
      setView('officer');
    },
  };
}
