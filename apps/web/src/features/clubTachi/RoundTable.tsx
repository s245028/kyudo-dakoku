import {
  hasShots,
  replaceArcher,
  swapArchers,
  withPositions,
  type ClubArcher,
  type ClubRound,
  type Shot,
} from '@kyudo/core';
import { useState } from 'react';
import { MemberMenu } from './MemberMenu.tsx';
import { ABSENT_LABEL, candidateNote, isPickable, type PickContext } from './pickSupport.ts';
import type { DirectoryEntry } from '../../lib/queries.ts';

/** 名前の下に出す、選考での状態。表示がない人は、いま続いている選考の対象ではない */
export type SelectionMark = { label: string; finished: boolean };

/** 匿名の欄（部員を削除した人）の選択肢の値 */
const ANONYMOUS_VALUE = '__anonymous__';
const columnKey = (archer: ClubArcher, index: number) => archer.memberId ?? `anonymous-${index}`;

const mark = (shot: Shot) => (shot === 1 ? '○' : shot === 0 ? '×' : '');
function ShotMark({ shot, animate = true }: { shot: Shot; animate?: boolean }) {
  if (shot === null) return null;
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      className={`${shot ? 'shot-hit' : 'shot-miss'}${animate ? ' jump' : ''}`}
    >
      {shot ? <circle cx="16" cy="16" r="12" /> : <path d="M6 6l20 20M26 6L6 26" />}
    </svg>
  );
}

/** 姓と名を2行に分ける。空白がなければそのまま */
function nameLines(name: string) {
  const [family, ...given] = name.split(/[\s\u3000]+/);
  return given.length ? (
    <>
      {family}
      <br />
      {given.join(' ')}
    </>
  ) : (
    name
  );
}

/** 表の表示順は左から最後の位置、右端が大前。内部の配列は大前から持つ。 */
export function RoundTable({
  record,
  directory,
  marks,
  editable = false,
  selfId,
  onChange,
  onFocus,
  context,
}: {
  record: ClubRound;
  directory?: readonly DirectoryEntry[];
  marks?: ReadonlyMap<string, SelectionMark>;
  editable?: boolean;
  selfId?: string | null;
  onChange?: (archers: ClubArcher[]) => void;
  onFocus?: (archer: number, shot: number) => void;
  /** その日の様子（欠席の連絡・ほかの立ち）。名前を直すシートの候補に使う */
  context?: PickContext;
}) {
  /** 名前を押して開いたシート */
  const [menu, setMenu] = useState<number | null>(null);
  /** 入れ替えの1人目（青い枠）。次に押した名前と入れ替える */
  const [swapFrom, setSwapFrom] = useState<number | null>(null);
  /** 射が入っている人を、ほかの人に差し替えようとしている。どう差し替えるか確かめる */
  const [replacing, setReplacing] = useState<{ index: number; memberId: string } | null>(null);
  const isSelf = (archer: ClubArcher) => archer.memberId !== null && selfId === archer.memberId;
  const columns = record.archers.map((archer, index) => ({ archer, index })).reverse();
  const update = (index: number, next: ClubArcher) =>
    onChange?.(record.archers.map((archer, at) => (at === index ? next : archer)));
  const personOf = (memberId: string) => directory?.find((candidate) => candidate.id === memberId);
  const choose = (index: number, memberId: string) => {
    const current = record.archers[index];
    if (!current || memberId === ANONYMOUS_VALUE || memberId === current.memberId) return;
    if (!memberId) {
      onChange?.(withPositions(record.archers.filter((_, at) => at !== index)));
      return;
    }
    // 同じ回にいる人を選んだら、2人の場所を入れ替える（射もその人について動く）
    const placedAt = record.archers.findIndex((archer) => archer.memberId === memberId);
    if (placedAt >= 0) {
      onChange?.(swapArchers(record.archers, index, placedAt));
      return;
    }
    const person = personOf(memberId);
    if (!person) return;
    if (hasShots(current)) {
      setReplacing({ index, memberId });
      return;
    }
    onChange?.(replaceArcher(record.archers, index, { memberId, name: person.name }, false));
  };
  const nameCell = (index: number) => {
    if (swapFrom === null) return setMenu(index);
    if (swapFrom !== index) {
      const other = record.archers[index]?.memberId;
      if (other) choose(swapFrom, other);
    }
    setSwapFrom(null);
  };
  const noteOf = (memberId: string) =>
    candidateNote(memberId, {
      marks: marks ?? new Map(),
      elsewhere: context?.elsewhere ?? new Map(),
      absent: context?.absent ?? new Set(),
    });
  const inTable = (id: string) => record.archers.some((archer) => archer.memberId === id);
  const unplaced = (directory ?? []).filter(
    (person) => isPickable(person) && !inTable(person.id) && !context?.elsewhere.has(person.id),
  );
  const ongoingFirst = [...unplaced].sort(
    (a, b) =>
      Number(marks?.get(b.id)?.finished === false) - Number(marks?.get(a.id)?.finished === false),
  );
  const others = (directory ?? []).filter(
    (person) => context?.elsewhere.has(person.id) && !inTable(person.id),
  );
  const menuArcher = menu === null ? undefined : record.archers[menu];
  const confirmReplace = (keepShots: boolean) => {
    const target = replacing && personOf(replacing.memberId);
    if (replacing && target) {
      onChange?.(
        replaceArcher(
          record.archers,
          replacing.index,
          { memberId: replacing.memberId, name: target.name },
          keepShots,
        ),
      );
    }
    setReplacing(null);
  };
  const replacingName = replacing && record.archers[replacing.index]?.name;
  return (
    <div className="club-round-scroll">
      {replacing && replacingName && (
        <div className="club-replace-confirm" role="alert">
          <p>{replacingName}さんの射が入っています。どう差し替えますか。</p>
          <div className="club-conflict-actions">
            <button type="button" className="small" onClick={() => confirmReplace(false)}>
              前の人の射を消して差し替える
            </button>
            <button type="button" className="small secondary" onClick={() => confirmReplace(true)}>
              名前だけ直す（射はそのまま）
            </button>
            <button type="button" className="small secondary" onClick={() => setReplacing(null)}>
              やめる
            </button>
          </div>
        </div>
      )}
      <table className="club-round-table">
        <tbody>
          <tr className="club-total-row">
            <th scope="row">的中</th>
            {columns.map(({ archer, index }) => {
              const entered = archer.shots.filter((shot) => shot !== null);
              const hits = entered.filter((shot) => shot === 1).length;
              return (
                <td key={columnKey(archer, index)} className={hits === 4 ? 'club-kaichu' : ''}>
                  {entered.length ? hits : ''}
                </td>
              );
            })}
          </tr>
          {([3, 2, 1, 0] as const).map((shotIndex) => (
            <tr key={shotIndex}>
              <th scope="row">{shotIndex + 1}本目</th>
              {columns.map(({ archer, index }) => (
                <td key={columnKey(archer, index)} className={isSelf(archer) ? 'club-self' : ''}>
                  {editable ? (
                    <button
                      type="button"
                      className="club-shot-cell shot-cell"
                      data-club-cell={`${index}:${shotIndex}`}
                      aria-label={`${archer.name}の${shotIndex + 1}本目：${mark(archer.shots[shotIndex]) || '空'}`}
                      onFocus={() => onFocus?.(index, shotIndex)}
                      onClick={() => {
                        const shots = [...archer.shots] as ClubArcher['shots'];
                        shots[shotIndex] =
                          shots[shotIndex] === null ? 1 : shots[shotIndex] === 1 ? 0 : null;
                        update(index, { ...archer, shots });
                      }}
                    >
                      <ShotMark
                        key={String(archer.shots[shotIndex])}
                        shot={archer.shots[shotIndex]}
                      />
                    </button>
                  ) : (
                    <span
                      className="club-shot-mark"
                      role="img"
                      aria-label={mark(archer.shots[shotIndex]) || '空'}
                    >
                      <ShotMark shot={archer.shots[shotIndex]} animate={false} />
                    </span>
                  )}
                </td>
              ))}
            </tr>
          ))}
          <tr className="club-name-row">
            <th scope="row">氏名</th>
            {columns.map(({ archer, index }) => (
              <td key={columnKey(archer, index)} className={isSelf(archer) ? 'club-self' : ''}>
                {editable && directory ? (
                  <button
                    type="button"
                    className="club-member-choice"
                    data-club-name={index}
                    data-swap-from={swapFrom === index || undefined}
                    aria-label={`${archer.position}の部員（${archer.name}）を直す`}
                    onClick={() => nameCell(index)}
                    onKeyDown={(event) => {
                      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                        // 画面の左から右へ。内部の並びは右端が先頭
                        const step = event.key === 'ArrowRight' ? -1 : 1;
                        const target = event.currentTarget
                          .closest('tr')
                          ?.querySelector<HTMLElement>(`[data-club-name="${index + step}"]`);
                        if (target) {
                          event.preventDefault();
                          target.focus();
                        }
                      } else if (event.key === ' ') {
                        event.preventDefault();
                        if (swapFrom === null) setSwapFrom(index);
                        else nameCell(index);
                      } else if (event.key === 'Delete') {
                        event.preventDefault();
                        choose(index, '');
                      }
                    }}
                  >
                    <span>{nameLines(archer.name)}</span>
                    {archer.memberId !== null && context?.absent.has(archer.memberId) && (
                      <small className="club-absent-flag">{ABSENT_LABEL}</small>
                    )}
                  </button>
                ) : (
                  <span className="club-name">{nameLines(archer.name)}</span>
                )}
                {archer.memberId !== null && marks?.get(archer.memberId) && (
                  <small
                    className={
                      marks.get(archer.memberId)!.finished
                        ? 'club-complete-mark'
                        : 'club-complete-mark club-ongoing-mark'
                    }
                  >
                    {marks
                      .get(archer.memberId)!
                      .label.split(' ')
                      .map((line) => (
                        <span key={line}>{line}</span>
                      ))}
                  </small>
                )}
              </td>
            ))}
          </tr>
          <tr className="club-position-row">
            <th scope="row">立ち順</th>
            {columns.map(({ archer, index }) => (
              <td key={columnKey(archer, index)}>{archer.position}</td>
            ))}
          </tr>
        </tbody>
      </table>
      {menuArcher && menu !== null && directory && (
        <MemberMenu
          open
          position={menuArcher.position}
          name={menuArcher.name}
          unplaced={ongoingFirst}
          others={others}
          noteOf={noteOf}
          onSwapStart={() => setSwapFrom(menu)}
          onReplace={(memberId) => choose(menu, memberId)}
          onTakeFrom={
            context?.onTakeFrom
              ? async (memberId) => {
                  const give = menuArcher.memberId;
                  if (!give) return '匿名の欄は、替えられません。';
                  const problem = await context.onTakeFrom!(memberId, give);
                  if (!problem) choose(menu, memberId);
                  return problem;
                }
              : undefined
          }
          onRemove={() => choose(menu, '')}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}
