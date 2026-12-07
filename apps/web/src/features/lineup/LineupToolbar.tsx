import { ConfirmButton } from '../../components/ConfirmButton.tsx';

type Props = {
  /** いまの並べ方の説明（例：全員・立ち・4人まで） */
  settingsLine: string;
  /** 自動で並べたあとか */
  arranged: boolean;
  /** 強練の画面か（強練は、ワンタップで並べるボタンを出す） */
  squadView: boolean;
  /** いまの画面に、並べた立ち順があるか（あれば「並べ直す」） */
  hasLineup: boolean;
  arranging: boolean;
  onArrange: () => void;
  onOpenSettings: () => void;
  canShuffle: boolean;
  onShuffle: () => void;
};

/** 並べ方の説明と、自動で並べる・シャッフルのボタン */
export function LineupToolbar(props: Props) {
  return (
    <div className="lineup-settings">
      <p>
        <span aria-hidden="true">{props.arranged ? '✓ ' : ''}</span>
        {props.settingsLine}
      </p>
      {props.squadView &&
        (props.hasLineup ? (
          <ConfirmButton
            label="強練メンバーで並べ直す"
            className="lineup-one-tap"
            disabled={props.arranging}
            onConfirm={props.onArrange}
          />
        ) : (
          <button
            type="button"
            className="lineup-one-tap"
            disabled={props.arranging}
            onClick={props.onArrange}
          >
            強練メンバーで並べる
          </button>
        ))}
      <button
        type="button"
        className="lineup-icon-button"
        aria-label="自動で並べる"
        onClick={props.onOpenSettings}
      >
        <span aria-hidden="true">⚙</span>
      </button>
      <button
        type="button"
        className="lineup-shuffle"
        disabled={!props.canShuffle}
        onClick={props.onShuffle}
      >
        <span aria-hidden="true">🔀 </span>シャッフル
      </button>
    </div>
  );
}
