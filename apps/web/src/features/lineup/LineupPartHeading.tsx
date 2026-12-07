type Props = {
  /** 区分の名前（前半・後半・全体・強練） */
  title: string;
  /** 練習の開始時刻（「17:30」のような文字）。なければ出さない */
  startsAt: string | null;
  /** 集合時刻。強練は、設定した時刻の文字をそのまま渡す */
  gatherAt: string | null;
  /** 参加する人数 */
  joining: number;
  /** 並べた立ちの数。並べていない・的の形のときは null */
  columns: number | null;
  /** 「前半を写す」を出す（後半の見出しだけ） */
  copy?: { enabled: boolean; onCopy: () => void } | undefined;
};

/** 区分ごとの見出し：名前・時刻・人数・立ちの数 */
export function LineupPartHeading(props: Props) {
  return (
    <header className="lineup-part-head">
      <h3>
        <span className="lineup-part-dot" aria-hidden="true" />
        {props.title}
      </h3>
      <span className="sub">
        {props.startsAt && `${props.startsAt}〜`}
        {props.gatherAt !== null && `（集合 ${props.gatherAt}）`} / {props.joining}人
        {props.columns !== null ? `・${props.columns}立ち` : ''}
      </span>
      {props.copy && (
        <button
          type="button"
          className="small secondary"
          disabled={!props.copy.enabled}
          onClick={props.copy.onCopy}
        >
          前半を写す
        </button>
      )}
    </header>
  );
}
