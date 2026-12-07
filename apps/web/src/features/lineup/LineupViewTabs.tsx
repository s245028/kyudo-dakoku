import type { SquadPart } from '@kyudo/core';

export type LineupViewChoice = 'regular' | SquadPart;

type Props = {
  choices: LineupViewChoice[];
  current: LineupViewChoice;
  /** 切り替えの札に出す名前と人数 */
  labelOf: (choice: LineupViewChoice) => string;
  /** 保存した立ち順が公開されているか */
  isPublished: (choice: LineupViewChoice) => boolean;
  onChoose: (choice: LineupViewChoice) => void;
};

/** 団練と強練（男子・女子）を切り替える */
export function LineupViewTabs({ choices, current, labelOf, isPublished, onChoose }: Props) {
  return (
    <div className="seg lineup-view" role="group" aria-label="団練と強練">
      {choices.map((choice) => (
        <button
          key={choice}
          type="button"
          className={current === choice ? 'seg-current' : undefined}
          aria-pressed={current === choice}
          onClick={() => onChoose(choice)}
        >
          {labelOf(choice)}
          {isPublished(choice) && <small className="lineup-view-published">✓ 公開中</small>}
        </button>
      ))}
    </div>
  );
}
