import { shortDate, type NextTournament } from '@kyudo/core';

const dateText = (tournament: NextTournament) =>
  tournament.from === tournament.to
    ? shortDate(tournament.from)
    : `${shortDate(tournament.from)}〜${shortDate(tournament.to)}`;

/** 強練期間の進み具合の線と、その下の2つの文 */
function TrainingLine({ tournament, today }: { tournament: NextTournament; today: string }) {
  const { training } = tournament;
  if (!training) return null;
  const period = `${shortDate(training.from)}〜${shortDate(training.to)}`;
  const onDay = tournament.state === 'today';
  let ratio = 0;
  let left = `強練期間 ${period}`;
  let right: string;
  if (onDay || training.phase === 'done') {
    ratio = 1;
    left = '強練期間 おわり';
    right = onDay ? '今日が大会' : `あと${tournament.daysLeft}日で大会`;
  } else if (training.phase === 'during') {
    ratio = training.ratio;
    left = `強練期間 ${training.day}日目 / ${training.total}日`;
    right = `今日 ${shortDate(today)}`;
  } else {
    right = `あと${training.daysUntil}日で始まる`;
  }
  return (
    <div className="next-card-training">
      <progress
        max={1}
        value={ratio}
        aria-label={`強練期間の進み具合 ${Math.round(ratio * 100)}%`}
      />
      <span>{left}</span>
      <span>{right}</span>
    </div>
  );
}

/** カレンダーの上の「次の大会」のカード。登録メンバーかどうかは出さない（メンバー発表の前に分からないように） */
export function NextTournamentCard({
  tournament,
  today,
  onOpen,
}: {
  tournament: NextTournament;
  today: string;
  /** 押すと、大会の日を開く */
  onOpen: (date: string) => void;
}) {
  const onDay = tournament.state === 'today';
  return (
    <button
      type="button"
      className="next-card"
      aria-label={`${onDay ? '今日は大会' : `次の大会まであと${tournament.daysLeft}日`}、${tournament.name}、${dateText(tournament)}`}
      onClick={() => onOpen(tournament.from > today ? tournament.from : today)}
    >
      <span className="next-card-arrow" aria-hidden="true">
        ›
      </span>
      <span className="next-card-count">
        <small>{onDay ? '今日は大会' : '次の大会まで'}</small>
        {onDay ? (
          <b className="next-card-today">当日</b>
        ) : (
          <b>
            {tournament.daysLeft}
            <small>日</small>
          </b>
        )}
      </span>
      <span className="next-card-name">
        <b>◎ {tournament.name}</b>
        <small>{dateText(tournament)}</small>
      </span>
      <TrainingLine tournament={tournament} today={today} />
    </button>
  );
}
