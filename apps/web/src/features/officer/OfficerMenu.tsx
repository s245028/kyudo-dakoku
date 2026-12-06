import type { OfficerSection } from '@kyudo/core';
import { useEffect, useRef, type TouchEvent } from 'react';
import { MOTION_MS, motionMs } from '../../lib/motion.ts';
import { useExitTransition } from '../../lib/useExitTransition.ts';
import {
  SECTION_GROUPS,
  SECTION_LABELS,
  TOURNAMENT_GROUPS,
  TRAINING_PERIOD_ONLY,
} from './sections.ts';
import { TournamentCard } from './TournamentCard.tsx';
import { useTournament } from './useTournament.ts';

/** 横にこれだけ動かしたら、1段目に戻る（px） */
const SWIPE_BACK_PX = 60;

export type MenuLevel = 'top' | 'tournament';

/**
 * 左から出る、役職の画面の項目の一覧。対応を待つ数は赤丸で出す。閉じるときは左へ引っ込む。
 * 「大会」を押すと、右へもう1段（スマホは入れ替わり、PC は右に並ぶ）
 */
export function OfficerMenu({
  open,
  level,
  today,
  sections,
  current,
  counts,
  selectionsViewOnly,
  onLevel,
  onSelect,
  onClose,
}: {
  open: boolean;
  level: MenuLevel;
  today: string;
  sections: readonly OfficerSection[];
  /** 開いている項目。役職の画面でないときは null */
  current: OfficerSection | null;
  counts: Partial<Record<OfficerSection, number>>;
  /** 選考を見るだけ（副務） */
  selectionsViewOnly: boolean;
  onLevel: (level: MenuLevel) => void;
  onSelect: (section: OfficerSection) => void;
  onClose: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  const secondPage = useRef<HTMLElement>(null);
  const swipeFrom = useRef<number | null>(null);
  const { mounted, shown } = useExitTransition(open, motionMs(MOTION_MS.slow));
  const tournament = useTournament(today, open);

  // 開いたとき・段を変えたときに、読み上げと操作の位置を、いまの段へ移す
  useEffect(() => {
    if (!open) return;
    if (level === 'tournament') secondPage.current?.focus();
    else panel.current?.focus();
  }, [open, mounted, level]);

  useEffect(() => {
    if (!open) return;
    const closeByKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', closeByKey);
    return () => window.removeEventListener('keydown', closeByKey);
  }, [open, onClose]);

  if (!mounted) return null;
  const allowedHere = (section: OfficerSection) => sections.includes(section);
  const tournamentItems = TOURNAMENT_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => allowedHere(item.section)),
  })).filter((group) => group.items.length > 0);
  const trainingNow = tournament.facts?.inTraining ?? false;

  const onTouchStart = (event: TouchEvent) => {
    swipeFrom.current = event.touches[0]?.clientX ?? null;
  };
  const onTouchEnd = (event: TouchEvent) => {
    const from = swipeFrom.current;
    const to = event.changedTouches[0]?.clientX;
    swipeFrom.current = null;
    if (from !== null && to !== undefined && to - from > SWIPE_BACK_PX) onLevel('top');
  };

  return (
    <div className={shown ? 'drawer-layer is-open' : 'drawer-layer'}>
      <button type="button" className="drawer-shade" aria-label="一覧を閉じる" onClick={onClose} />
      <div className="drawer" data-level={level}>
        <div className="drawer-pages">
          <nav className="drawer-page" aria-label="役職の項目" tabIndex={-1} ref={panel}>
            <h2>役職の項目</h2>
            {SECTION_GROUPS.map((group) => {
              const visible = group.sections.filter(allowedHere);
              if (visible.length === 0) return null;
              return (
                <section key={group.label}>
                  <h3>{group.label}</h3>
                  <ul className="list">
                    {group.branch ? (
                      <li>
                        <button
                          type="button"
                          className="drawer-item"
                          aria-current={
                            level === 'tournament' || (current && group.sections.includes(current))
                              ? 'page'
                              : undefined
                          }
                          aria-expanded={level === 'tournament'}
                          onClick={() => onLevel('tournament')}
                        >
                          <span>
                            大会<small className="drawer-hint">選考・強練</small>
                          </span>
                          <span aria-hidden="true">›</span>
                        </button>
                      </li>
                    ) : (
                      visible.map((section) => (
                        <li key={section}>
                          <button
                            type="button"
                            className="drawer-item"
                            aria-current={section === current ? 'page' : undefined}
                            onClick={() => onSelect(section)}
                          >
                            {SECTION_LABELS[section]}
                            {!!counts[section] && (
                              <span
                                className="menu-badge"
                                aria-label={`対応待ち${counts[section]}`}
                              >
                                {counts[section]}
                              </span>
                            )}
                          </button>
                        </li>
                      ))
                    )}
                  </ul>
                </section>
              );
            })}
          </nav>
          <nav
            className="drawer-page drawer-second"
            aria-label="大会の項目"
            tabIndex={-1}
            ref={secondPage}
            aria-hidden={level !== 'tournament'}
            inert={level !== 'tournament' ? true : undefined}
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
          >
            <button type="button" className="drawer-back" onClick={() => onLevel('top')}>
              ‹ 役職の項目
            </button>
            <p className="drawer-crumbs">役職の項目 › 大会</p>
            <h2>大会</h2>
            <TournamentCard tournament={tournament} />
            {tournamentItems.map((group) => (
              <section key={group.label}>
                <h3>{group.label}</h3>
                <ul className="list">
                  {group.items.map(({ section, hint }) => {
                    const locked = TRAINING_PERIOD_ONLY.includes(section) && !trainingNow;
                    return (
                      <li key={section}>
                        <button
                          type="button"
                          className="drawer-item"
                          aria-current={section === current ? 'page' : undefined}
                          disabled={locked}
                          onClick={() => onSelect(section)}
                        >
                          <span>
                            {SECTION_LABELS[section]}
                            {locked && <small className="drawer-hint">強練の期間だけ</small>}
                            {!locked && hint && <small className="drawer-hint">{hint}</small>}
                          </span>
                          {section === 'squadStats' && (
                            <small className="drawer-tag">部員も見る</small>
                          )}
                          {section === 'selections' && selectionsViewOnly && (
                            <small className="drawer-tag">見るだけ・補充</small>
                          )}
                          {!!counts[section] && (
                            <span className="menu-badge" aria-label={`対応待ち${counts[section]}`}>
                              {counts[section]}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </nav>
        </div>
      </div>
    </div>
  );
}
