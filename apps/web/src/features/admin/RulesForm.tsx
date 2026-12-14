import {
  PART_LABELS,
  PARTS,
  RULE_CONDITION_LABELS,
  RULE_CONDITIONS,
  type PracticeRule,
} from '@kyudo/core';
import { useState, type FormEvent } from 'react';
import { ConfirmButton } from '../../components/ConfirmButton.tsx';
import { TimeField } from '../../components/TimeField.tsx';
import { WEEKDAY_LABELS } from '../../lib/format.ts';
import type { StoredRule } from '../../lib/queries.ts';
import { Options } from './Options.tsx';
import { groupRulesByWeekday } from './ruleGroups.ts';
import type { RunAction } from '../../lib/useAction.ts';

type RulesFormProps = { rules: StoredRule[]; sending: boolean; run: RunAction };

/** 区分と時刻の入力欄 */
function TimeFields({ rule }: { rule?: PracticeRule }) {
  return (
    <>
      <label>
        区分
        <select name="part" defaultValue={rule?.part ?? 'whole'}>
          <Options values={PARTS} labels={PART_LABELS} />
        </select>
      </label>
      <TimeField
        name="deadline"
        label="集合時刻（遅刻の基準）"
        defaultValue={rule?.deadline}
        required
        compact
      />
      <TimeField
        name="startTime"
        label="練習開始"
        defaultValue={rule?.startTime}
        required
        compact
        likeField="deadline"
      />
      <TimeField
        name="endTime"
        label="練習終了（これより後の入室は欠席）"
        defaultValue={rule?.endTime ?? ''}
        compact
        afterField="startTime"
      />
    </>
  );
}

export function RulesForm({ rules, sending, run }: RulesFormProps) {
  /** 直している行の id */
  const [editing, setEditing] = useState<string | null>(null);

  /** `rule` があれば、その曜日と条件のルールを直す。なければ入力欄の曜日と条件で足す */
  async function save(event: FormEvent<HTMLFormElement>, rule?: PracticeRule) {
    event.preventDefault();
    const form = event.currentTarget;
    const input: Record<string, unknown> = Object.fromEntries(new FormData(form));
    const ok = await run('admin-save-rule', {
      rule: {
        ...input,
        weekday: rule?.weekday ?? Number(input['weekday']),
        condition: rule?.condition ?? input['condition'],
      },
    });
    if (!ok) return;
    if (rule) setEditing(null);
    else form.reset();
  }

  return (
    <>
      <p className="rule-intro">集合を過ぎた入室は遅刻。行を押すと変更・削除できます。</p>
      <div className="rule-days">
        {groupRulesByWeekday(rules).map((day) => (
          <section key={day.weekday} className="rule-day">
            <header className="rule-day-head">
              <h3>{WEEKDAY_LABELS[day.weekday]}曜</h3>
              {day.end.kind === 'unset' && <small>終了：未設定</small>}
              {day.end.kind === 'same' && <small>終了：{day.end.time}</small>}
            </header>
            <ul>
              {day.rules.map((rule) => {
                const open = editing === rule.id;
                return (
                  <li key={rule.id} className="rule-item">
                    <button
                      type="button"
                      className="rule-row"
                      aria-expanded={open}
                      onClick={() => setEditing(open ? null : rule.id)}
                    >
                      <span className="rule-condition">
                        {RULE_CONDITION_LABELS[rule.condition]}
                      </span>
                      <span className="rule-times">
                        <span className="rule-time">
                          <b>{rule.deadline}</b>
                          <small>集合</small>
                        </span>
                        <i aria-hidden="true">→</i>
                        <span className="rule-time">
                          <b>{rule.startTime}</b>
                          <small>開始</small>
                        </span>
                        {day.end.kind === 'mixed' && (
                          <small className="rule-end">
                            {rule.endTime ? `${rule.endTime} 終了` : '終了未設定'}
                          </small>
                        )}
                      </span>
                      <span className={`rule-part rule-part-${rule.part}`}>
                        {PART_LABELS[rule.part]}
                      </span>
                      <span className="rule-chevron" aria-hidden="true" data-open={open} />
                    </button>
                    {open && (
                      <form className="rule-form" onSubmit={(event) => void save(event, rule)}>
                        <TimeFields rule={rule} />
                        <div className="rule-form-actions">
                          <ConfirmButton
                            label="削除"
                            className="small secondary rule-delete"
                            disabled={sending}
                            onConfirm={() => void run('admin-delete-rule', { ruleId: rule.id })}
                          />
                          <button type="submit" disabled={sending}>
                            この内容で保存
                          </button>
                        </div>
                      </form>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      <h3>ルールを追加</h3>
      <form className="form" onSubmit={(event) => void save(event)}>
        <p className="sub">曜日と条件が同じルールは、上書きします。</p>
        <label>
          曜日
          <select name="weekday" defaultValue={1}>
            {WEEKDAY_LABELS.map((label, weekday) => (
              <option key={label} value={weekday}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          条件
          <select name="condition" defaultValue="all">
            <Options values={RULE_CONDITIONS} labels={RULE_CONDITION_LABELS} />
          </select>
        </label>
        <TimeFields />
        <button type="submit" disabled={sending}>
          ルールを追加
        </button>
      </form>
    </>
  );
}
