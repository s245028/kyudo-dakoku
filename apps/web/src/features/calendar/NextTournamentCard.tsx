import { shortDate, type NextTournament } from '@kyudo/core';

/** `12/27〜28`（同じ月）、`12/31〜1/2`（月をまたぐ）、`12/27`（1日だけ） */
const dateText = (tournament: NextTournament) => {
  const { from, to } = tournament;
  if (from === to) return shortDate(from);
  return from.slice(0, 7) === to.slice(0, 7)
    ? `${shortDate(from)}〜${Number(to.slice(8))}`
    : `${shortDate(from)}〜${shortDate(to)}`;
};

/** 強練期間の進み具合（0〜1）。強練の前は 0、終わったあとは 1。当日・強練が決まっていない大会は線を出さない（null） */
function trainingRatio(tournament: NextTournament): number | null {
  const { training } = tournament;
  if (!training || tournament.state === 'today') return null;
  if (training.phase === 'before') return 0;
  if (training.phase === 'done') return 1;
  return training.ratio;
}

/** 読み上げ用の、強練期間の説明（目で見る文字は出さない） */
function trainingText(tournament: NextTournament): string {
  const { training } = tournament;
  if (!training || tournament.state === 'today') return '';
  if (training.phase === 'during') return `、強練期間 ${training.day}日目 / ${training.total}日`;
  if (training.phase === 'before') return `、強練はあと${training.daysUntil}日で始まる`;
  return '、強練期間は終わり';
}

/**
 * カレンダーの上の「次の大会」の1行のバー。左から「あと ○日」「◎ 大会名」日付「›」。
 * 下のふちの細い線が、強練期間の進み具合。登録メンバーかどうかは出さない（メンバー発表の前に分からないように）
 */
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
  const ratio = trainingRatio(tournament);
  return (
    <button
      type="button"
      className="next-card"
      aria-label={`${onDay ? '今日は大会' : `次の大会まであと${tournament.daysLeft}日`}、${tournament.name}、${dateText(tournament)}${trainingText(tournament)}`}
      onClick={() => onOpen(tournament.from > today ? tournament.from : today)}
    >
      {onDay ? (
        <b className="next-card-today">今日</b>
      ) : (
        <>
          <small>あと</small>
          <b className="next-card-days">{tournament.daysLeft}</b>
          <small>日</small>
        </>
      )}
      <b className="next-card-name">◎ {tournament.name}</b>
      <small className="next-card-date">{dateText(tournament)}</small>
      <span className="next-card-arrow" aria-hidden="true">
        ›
      </span>
      {ratio !== null && (
        <progress className="next-card-line" max={1} value={ratio} aria-hidden="true" />
      )}
    </button>
  );
}
