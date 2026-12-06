import {
  MAX_TOURNAMENTS,
  PLACES_RANGE,
  STARTERS_RANGE,
  trainingPeriod,
  type Selection,
  type Tournament,
} from '@kyudo/core';
import { dateWithWeekday } from '../../lib/format.ts';

const range = (min: number, max: number) =>
  Array.from({ length: max - min + 1 }, (_, i) => min + i);

/** 数字を選ぶ小さなボタンの列 */
function NumberChips({
  label,
  min,
  max,
  value,
  onChange,
}: {
  label: string;
  min: number;
  max: number;
  value: number | null;
  onChange: (value: number) => void;
}) {
  return (
    <div className="number-chips" role="group" aria-label={label}>
      {range(min, max).map((number) => (
        <button
          key={number}
          type="button"
          aria-pressed={value === number}
          onClick={() => onChange(number)}
        >
          {number}
        </button>
      ))}
    </div>
  );
}

const sameTournament = (a: Tournament, b: Tournament) =>
  a.name === b.name && a.from === b.from && a.to === b.to;

const rangeLabel = (tournament: Tournament) =>
  tournament.from === tournament.to
    ? dateWithWeekday(tournament.from)
    : `${dateWithWeekday(tournament.from)}〜${dateWithWeekday(tournament.to)}`;

/** 選考の設定の「大会と強練」と「メンバーの人数」 */
export function TrainingFields({
  value,
  set,
  others,
  today,
  savedAnnounceOn,
}: {
  value: Selection;
  set: (next: Partial<Selection>) => void;
  /** ほかの選考（男子の選考なら女子の選考）にある大会。同じ大会を選べる */
  others: Tournament[];
  today: string;
  /** 今、保存されている公開する日（変えただけで、まだ保存していないかを見分ける） */
  savedAnnounceOn: string | null;
}) {
  const label = value.gender === 'female' ? '女子' : value.gender === 'male' ? '男子' : '男女';
  const setTournament = (index: number, next: Partial<Tournament>) =>
    set({
      tournaments: value.tournaments.map((tournament, at) =>
        at === index ? { ...tournament, ...next } : tournament,
      ),
    });
  const addTournament = (tournament: Tournament) => {
    const tournaments = [...value.tournaments, tournament];
    set({
      tournaments,
      trainingFrom: value.trainingFrom ?? (today < tournament.from ? today : tournament.from),
    });
  };
  const free = others.filter(
    (candidate) => !value.tournaments.some((tournament) => sameTournament(tournament, candidate)),
  );
  const starters = value.starters;
  const reserves = starters === null ? null : Math.max(0, value.places - starters);
  const period = trainingPeriod(value);

  return (
    <>
      <section className="selection-card" aria-label="大会と強練">
        <h4>大会と強練</h4>
        {value.tournaments.map((tournament, index) => (
          <div key={index} className="tournament-row">
            <label>
              大会
              <input
                value={tournament.name}
                placeholder="例：中四国学生弓道選手権"
                onChange={(event) => setTournament(index, { name: event.target.value })}
              />
            </label>
            <div className="club-form-grid">
              <label>
                大会の初日
                <input
                  type="date"
                  value={tournament.from}
                  onChange={(event) =>
                    setTournament(index, {
                      from: event.target.value,
                      to: tournament.to < event.target.value ? event.target.value : tournament.to,
                    })
                  }
                />
              </label>
              <label>
                最終日
                <input
                  type="date"
                  value={tournament.to}
                  min={tournament.from}
                  onChange={(event) => setTournament(index, { to: event.target.value })}
                />
              </label>
            </div>
            <button
              type="button"
              className="small secondary"
              onClick={() => {
                const tournaments = value.tournaments.filter((_, at) => at !== index);
                set({ tournaments, trainingFrom: tournaments.length ? value.trainingFrom : null });
              }}
            >
              この大会を消す
            </button>
          </div>
        ))}
        {value.tournaments.length < MAX_TOURNAMENTS && (
          <button
            type="button"
            className="small secondary"
            onClick={() => addTournament({ name: '', from: today, to: today })}
          >
            ＋ 大会を足す
          </button>
        )}
        {free.length > 0 && value.tournaments.length < MAX_TOURNAMENTS && (
          <div className="tournament-reuse">
            <p>ほかの選考と同じ大会</p>
            {free.map((tournament) => (
              <button
                key={`${tournament.name}${tournament.from}${tournament.to}`}
                type="button"
                className="small secondary"
                onClick={() => addTournament(tournament)}
              >
                ＋ {tournament.name}（{rangeLabel(tournament)}）
              </button>
            ))}
          </div>
        )}
        {value.tournaments.length > 0 && (
          <label>
            強練の開始日
            <input
              type="date"
              value={value.trainingFrom ?? ''}
              onChange={(event) => set({ trainingFrom: event.target.value || null })}
            />
          </label>
        )}
        <p className="selection-hint">
          {period
            ? `強練の期間：${dateWithWeekday(period.from)}〜${dateWithWeekday(period.to)}。期間中、登録メンバーは後半の練習になります（前半に出る日は、前後半の変更で主将が承認します）。`
            : '大会・強練の開始日・スタメンを決めると、強練の期間になります。'}
        </p>
      </section>

      <section className="selection-card" aria-label="メンバーの人数">
        <h4>メンバーの人数（{label}）</h4>
        <p className="selection-label">登録するメンバー（「メンバーに入れる人数」）</p>
        <NumberChips
          label="登録するメンバーの人数"
          min={PLACES_RANGE.min}
          max={PLACES_RANGE.max}
          value={value.places}
          onChange={(places) =>
            set({
              places,
              starters:
                value.starters !== null && value.starters > places ? places : value.starters,
            })
          }
        />
        <p className="selection-label">スタメン（何人立ち）</p>
        <NumberChips
          label="スタメンの人数"
          min={STARTERS_RANGE.min}
          max={Math.min(STARTERS_RANGE.max, value.places)}
          value={starters}
          onChange={(next) => set({ starters: next })}
        />
        <p className="selection-summary">
          {starters === null
            ? '→ スタメンを選ぶと、控えの人数が出ます'
            : `→ 登録 ${value.places}人＝スタメン ${starters}人立ち＋控え ${reserves}人`}
        </p>
      </section>
      <section className="selection-card" aria-label="メンバーの公開">
        <h4>メンバーの公開</h4>
        <p className="selection-hint">
          登録メンバーのチェックは、公開の日になるまで、部員には見えません。公開の日から、強練の参加・期間中の後半への変更・強練の立ち順が、部員に見えるようになります。部活ないかラインで発表する日に合わせて決めてください。男女の大会では、公開の日は男子と女子で共通です。
        </p>
        <label>
          公開の日
          <input
            type="date"
            value={value.announceOn ?? ''}
            onChange={(event) => set({ announceOn: event.target.value || null })}
          />
        </label>
        <div className="selection-announce-actions">
          <button
            type="button"
            className="small secondary"
            onClick={() => set({ announceOn: today })}
          >
            メンバーを公開する
          </button>
          {value.announceOn !== null && (
            <button
              type="button"
              className="small secondary"
              onClick={() => set({ announceOn: null })}
            >
              未定に戻す（部員に見えなくする）
            </button>
          )}
        </div>
        <p className="selection-summary">
          {value.announceOn === null
            ? '公開の日：未定（部員には見えません）'
            : value.announceOn <= today
              ? value.announceOn === savedAnnounceOn
                ? '✓ 公開済み：部員に登録メンバーが見えます'
                : '保存すると公開されます'
              : `${dateWithWeekday(value.announceOn)}に公開します。それまでは、部員に見えません`}
        </p>
      </section>
    </>
  );
}
