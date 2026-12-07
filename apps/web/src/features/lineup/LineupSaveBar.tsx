import type { LineupPart } from '@kyudo/core';
import { Switch } from '../../components/Switch.tsx';

type Props = {
  /** 画面の下の帯を出すか */
  visible: boolean;
  /** 編集を始めたあとに、ほかの人が保存し直した区分 */
  stale: LineupPart[];
  partLabel: (part: LineupPart) => string;
  /** サーバーに保存した立ち順があるか（なければ「削除された」と知らせる） */
  isSaved: (part: LineupPart) => boolean;
  /** 相手の内容を表示する（自分の編集を捨てる） */
  onTakeTheirs: (part: LineupPart) => void;
  /** 自分の内容を残す（上書きを承知で保存できるようにする） */
  onKeepMine: (part: LineupPart) => void;
  /** 保存の失敗など。衝突の知らせを出しているときは出さない */
  error: string | null;
  /** 並べた立ち順がある（なければ帯の下の段は出さない） */
  hasLineups: boolean;
  dirty: boolean;
  published: boolean;
  /** 公開を切り替えられる区分がない */
  publishDisabled: boolean;
  onPublishChange: (value: boolean) => void;
  publishLabel: string;
  /** メンバー発表の前で、公開できない強練の立ち順がある */
  hasLocked: boolean;
  twoParts: boolean;
  sending: boolean;
  canUndo: boolean;
  onUndo: () => void;
  onSave: () => void;
};

/** 立ち順の画面の下に出す、保存・公開・戻すの帯 */
export function LineupSaveBar(props: Props) {
  const { stale, dirty } = props;
  return (
    <div className="lineup-bar" hidden={!props.visible}>
      {stale.map((part) => (
        <div key={part} className="notice lineup-conflict" role="alert">
          <p>
            ほかの人が{props.partLabel(part)}を{props.isSaved(part) ? '保存' : '削除'}
            しました。このまま保存すると上書きになります。
          </p>
          <div className="notice-actions">
            <button type="button" className="small" onClick={() => props.onTakeTheirs(part)}>
              相手の内容を表示する
            </button>
            <button
              type="button"
              className="small secondary"
              onClick={() => props.onKeepMine(part)}
            >
              自分の内容を残す
            </button>
          </div>
        </div>
      ))}
      <p className="form-error" role="alert">
        {stale.length === 0 && props.error}
      </p>
      {props.hasLineups && (
        <div className="lineup-bar-row">
          <span className={dirty ? 'lineup-status lineup-status-dirty' : 'lineup-status'}>
            {dirty ? '未保存' : '保存済み'}
          </span>
          <Switch
            className="lineup-publish"
            checked={props.published}
            disabled={props.publishDisabled}
            onChange={props.onPublishChange}
          >
            {props.publishLabel}
          </Switch>
          {props.hasLocked && (
            <span className="lineup-bar-note lineup-bar-lock">
              メンバー発表の前は、強練の立ち順は公開できません
            </span>
          )}
          {props.twoParts && <span className="lineup-bar-note">前半・後半をまとめて保存</span>}
          <button
            type="button"
            className="small secondary"
            disabled={props.sending || !props.canUndo}
            onClick={props.onUndo}
          >
            ↶ 戻す
          </button>
          <button
            type="button"
            className="small"
            disabled={props.sending || !dirty || stale.length > 0}
            onClick={props.onSave}
          >
            保存する
          </button>
        </div>
      )}
    </div>
  );
}
