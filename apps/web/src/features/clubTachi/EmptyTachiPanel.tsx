import { PART_LABELS, type CopySource, type Part } from '@kyudo/core';
import { useState } from 'react';
import { dateWithWeekday } from '../../lib/format.ts';

/** 写す先の立ちと、そこに入れる人（大前から） */
export type CopyTarget = { tachi: number; memberIds: string[] };

/**
 * 人がいない立ちを開いたときの、入れ方の選び方。前の記録を写す・1日分を写す・立ち順から・名札を押す。
 * 写すのは人と並びだけ（○×は写さない）
 */
export function EmptyTachiPanel({
  tachi,
  tachiTotal,
  sources,
  lineupGroups,
  nameOf,
  onCopy,
  onPick,
  onBlank,
}: {
  tachi: number;
  tachiTotal: number;
  sources: readonly CopySource[];
  /** その日の立ち順（区分の全部の立ち）。なければ空 */
  lineupGroups: readonly (readonly string[])[];
  nameOf: (memberId: string) => string;
  onCopy: (targets: CopyTarget[], label: string) => Promise<void>;
  onPick: () => void;
  onBlank: () => void;
}) {
  const [sourceAt, setSourceAt] = useState(0);
  const source = sources[sourceAt];
  const [sourceTachi, setSourceTachi] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const chosenTachi =
    source?.tachis.find((entry) => entry.tachi === (sourceTachi ?? tachi)) ?? source?.tachis[0];
  // 区分が混ざるときだけ、日付のあとに区分を出す
  const showPart = new Set(sources.map((entry) => entry.part)).size > 1;
  const sourceLabel = (entry: CopySource) =>
    `${dateWithWeekday(entry.date)}${showPart ? `（${PART_LABELS[entry.part as Part]}）` : ''}`;
  const run = async (targets: CopyTarget[], label: string) => {
    setSending(true);
    try {
      await onCopy(targets, label);
    } finally {
      setSending(false);
    }
  };
  const namesOf = (ids: readonly string[]) => ids.map((id) => nameOf(id).split(/\s/)[0]).join('・');
  const lineupHere = lineupGroups[tachi - 1];
  return (
    <section className="empty-tachi" aria-label={`${tachi}立ち目の人を入れる`}>
      <h3>{tachi}立ち目の人を入れる</h3>
      <div className="empty-tachi-options">
        <div className="empty-tachi-option">
          <h4>前の記録の並びを写す</h4>
          {chosenTachi && source ? (
            <>
              <p>
                {sourceLabel(source)} {chosenTachi.tachi}立ち目：{namesOf(chosenTachi.memberIds)}
              </p>
              <div className="empty-tachi-pick">
                <label>
                  日付
                  <select
                    value={sourceAt}
                    onChange={(event) => {
                      setSourceAt(Number(event.target.value));
                      setSourceTachi(null);
                    }}
                  >
                    {sources.map((entry, index) => (
                      <option key={`${entry.date}:${entry.part}`} value={index}>
                        {sourceLabel(entry)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  何立ち目
                  <select
                    value={chosenTachi.tachi}
                    onChange={(event) => setSourceTachi(Number(event.target.value))}
                  >
                    {source.tachis.map((entry) => (
                      <option key={entry.tachi} value={entry.tachi}>
                        {entry.tachi}立ち目
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <button
                type="button"
                className="small"
                disabled={sending}
                onClick={() =>
                  void run(
                    [{ tachi, memberIds: chosenTachi.memberIds }],
                    `${sourceLabel(source)} ${chosenTachi.tachi}立ち目`,
                  )
                }
              >
                この並びを写す
              </button>
            </>
          ) : (
            <p className="sub">写せる前の記録がありません</p>
          )}
        </div>
        <div className="empty-tachi-option">
          <h4>前の記録の1日分をまとめて写す</h4>
          {source ? (
            <>
              <p>
                {sourceLabel(source)}：{source.tachis.length}立ち・
                {source.tachis.reduce((sum, entry) => sum + entry.memberIds.length, 0)}人
                {tachiTotal > source.tachis.length && '（足りない立ちは、そのまま）'}
              </p>
              <button
                type="button"
                className="small secondary"
                disabled={sending}
                onClick={() =>
                  void run(
                    source.tachis.map((entry) => ({
                      tachi: entry.tachi,
                      memberIds: entry.memberIds,
                    })),
                    `${sourceLabel(source)}の1〜${source.tachis.length}立ち目`,
                  )
                }
              >
                1日分を写す
              </button>
            </>
          ) : (
            <p className="sub">写せる前の記録がありません</p>
          )}
        </div>
        <div className="empty-tachi-option">
          <h4>立ち順から入れる</h4>
          <p className="sub">
            {lineupHere?.length
              ? `${tachi}立ち目：${namesOf(lineupHere)}`
              : 'この日の立ち順は残っていません'}
          </p>
          {lineupHere?.length ? (
            <button
              type="button"
              className="small secondary"
              disabled={sending}
              onClick={() => void run([{ tachi, memberIds: [...lineupHere] }], '立ち順')}
            >
              立ち順から入れる
            </button>
          ) : null}
        </div>
        <div className="empty-tachi-option">
          <h4>名札を押して入れる</h4>
          <p className="sub">過去の日をノートを見ながら入れるとき</p>
          <button type="button" className="small" onClick={onPick}>
            人を入れる画面へ
          </button>
        </div>
      </div>
      <button type="button" className="small secondary" onClick={onBlank}>
        空の表から始める
      </button>
    </section>
  );
}
