import { RULE_CONDITIONS } from '@kyudo/core';
import type { StoredRule } from '../../lib/queries.ts';

/** カードを並べる曜日の順。0=日曜を最後に回す */
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

export type RuleDay = {
  weekday: number;
  /** 条件の順（全員→4・5コマなし→4コマあり→5コマあり） */
  rules: StoredRule[];
  /** 見出しに出す終了時刻。全部未設定なら null の「未設定」、全部同じならその時刻。ばらばらなら出さない */
  end: { kind: 'unset' } | { kind: 'same'; time: string } | { kind: 'mixed' };
};

function endOf(rules: readonly StoredRule[]): RuleDay['end'] {
  const times = new Set(rules.map((rule) => rule.endTime ?? ''));
  if (times.size !== 1) return { kind: 'mixed' };
  const [only] = [...times];
  return only ? { kind: 'same', time: only } : { kind: 'unset' };
}

/** ルールを曜日ごとにまとめる。月→日の順で、ルールのない曜日は出さない */
export function groupRulesByWeekday(rules: readonly StoredRule[]): RuleDay[] {
  return WEEKDAY_ORDER.flatMap((weekday) => {
    const ofDay = rules
      .filter((rule) => rule.weekday === weekday)
      .toSorted(
        (a, b) => RULE_CONDITIONS.indexOf(a.condition) - RULE_CONDITIONS.indexOf(b.condition),
      );
    return ofDay.length > 0 ? [{ weekday, rules: ofDay, end: endOf(ofDay) }] : [];
  });
}
