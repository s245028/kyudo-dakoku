import { type StoredSelection } from '../../../lib/clubTachiQueries.ts';
import { dateWithWeekday } from '../../../lib/format.ts';
import { genderLabel } from './labels.ts';

export function SelectionDetail({ chosen, today }: { chosen: StoredSelection; today: string }) {
  const announced = chosen.announceOn !== null && chosen.announceOn <= today;
  return (
    <dl className="club-selection-settings">
      <div>
        <dt>対象</dt>
        <dd>{genderLabel(chosen.gender)}</dd>
      </div>
      <div>
        <dt>期間</dt>
        <dd>
          {dateWithWeekday(chosen.from)}〜{dateWithWeekday(chosen.to)}
        </dd>
      </div>
      <div>
        <dt>規定本数</dt>
        <dd>最初の{chosen.countShots}射</dd>
      </div>
      <div>
        <dt>下限本数</dt>
        <dd>{chosen.requiredShots}射</dd>
      </div>
      <div>
        <dt>メンバーに入れる人数</dt>
        <dd>
          {chosen.places}人
          {chosen.starters !== null && (
            <small>
              （スタメン{chosen.starters}人立ち＋控え{chosen.places - chosen.starters}人）
            </small>
          )}
        </dd>
      </div>
      <div>
        <dt>メンバーの公開</dt>
        <dd>
          {chosen.announceOn === null
            ? '未定'
            : announced
              ? '✓ 公開済み'
              : `${dateWithWeekday(chosen.announceOn)}に公開`}
          <small>
            {announced
              ? '（強練の参加・期間中の後半への変更・強練の立ち順が、部員に見えています）'
              : '（公開の日まで、登録メンバーは部員に見えません）'}
          </small>
        </dd>
      </div>
      {chosen.tournaments.length > 0 && (
        <div>
          <dt>大会・強練</dt>
          <dd>
            {chosen.tournaments.map((tournament) => (
              <span key={`${tournament.name}${tournament.from}`} className="block">
                {tournament.name}（{dateWithWeekday(tournament.from)}
                {tournament.to !== tournament.from && `〜${dateWithWeekday(tournament.to)}`}）
              </span>
            ))}
            {chosen.trainingFrom && <small>強練は{dateWithWeekday(chosen.trainingFrom)}から</small>}
          </dd>
        </div>
      )}
      <div>
        <dt>届いた人の立ち</dt>
        <dd>{chosen.includeCompleted ? '入れる' : '立ちに入れない'}</dd>
      </div>
      <div>
        <dt>補充の期限</dt>
        <dd>
          {dateWithWeekday(chosen.supplementUntil)}まで
          <small>（理由がある人だけ、終了日のあとに足りない射を補充できます）</small>
        </dd>
      </div>
      {chosen.memo && (
        <div>
          <dt>メモ</dt>
          <dd>{chosen.memo}</dd>
        </div>
      )}
    </dl>
  );
}
