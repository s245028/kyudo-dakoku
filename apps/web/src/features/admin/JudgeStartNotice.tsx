import { judgeStartLabel } from '@kyudo/core';

/** 出欠の判定がまだ始まっていないことを知らせる一行（判定を始める日が空か、まだ先のとき） */
export function JudgeStartNotice({ judgeStartDate }: { judgeStartDate: string | null }) {
  return (
    <p className="judge-start-notice" role="status">
      出欠の判定は {judgeStartLabel(judgeStartDate)}
    </p>
  );
}
