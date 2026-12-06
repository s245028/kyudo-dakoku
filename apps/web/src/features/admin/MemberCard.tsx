import {
  ADMIN_LABEL,
  adminOnlyRefusal,
  GRADE_LABELS,
  GRADES,
  MEMBER_STATUSES,
  ROLE_LABELS,
  roleLabels,
  ROLES,
  STATUS_LABELS,
} from '@kyudo/core';
import { useState, type FormEvent } from 'react';
import { ConfirmButton } from '../../components/ConfirmButton.tsx';
import type { RosterEntry } from '../../lib/queries.ts';
import { DeleteMember } from './DeleteMember.tsx';
import { Options } from './Options.tsx';
import type { RunAction } from '../../lib/useAction.ts';
import { Collapse } from '../../components/Collapse.tsx';
import { useSavedFlash } from '../../lib/useSavedFlash.ts';

type MemberCardProps = {
  member: RosterEntry;
  viewerIsAdmin: boolean;
  sending: boolean;
  run: RunAction;
};

export function MemberCard({ member, viewerIsAdmin, sending, run }: MemberCardProps) {
  const [open, setOpen] = useState(false);
  const saved = useSavedFlash();
  const refusal = adminOnlyRefusal({
    actorIsAdmin: viewerIsAdmin,
    targetIsAdmin: member.isAdmin,
  });

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { isAdmin, ...fields } = Object.fromEntries(new FormData(event.currentTarget));
    // 管理者の指定は、管理者だけが送る
    const changes = viewerIsAdmin ? { ...fields, isAdmin: isAdmin === 'on' } : fields;
    if (await run('admin-update-member', { memberId: member.id, changes })) {
      setOpen(false);
      saved.mark();
    }
  }

  return (
    <li className={saved.flashing ? 'expandable flash' : 'expandable'}>
      <button
        type="button"
        className="expand-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>
          <strong>{member.name}</strong>
          <small className="sub">
            {member.studentNo}・{GRADE_LABELS[member.grade]}
          </small>
        </span>
        <span className="sub">
          {[...roleLabels(member), STATUS_LABELS[member.status]].join('・')}
          {!member.linked && '・スマホ未登録'}
        </span>
      </button>
      <Collapse open={open}>
        {refusal ? (
          <p className="row-note">{refusal}</p>
        ) : (
          <>
            <form className="form" onSubmit={(event) => void save(event)}>
              <div className="name-fields">
                <label>
                  苗字
                  <input
                    name="familyName"
                    defaultValue={member.familyName ?? member.name.split(' ')[0]}
                    maxLength={14}
                    required
                  />
                </label>
                <label>
                  名前
                  <input
                    name="givenName"
                    defaultValue={member.givenName ?? member.name.split(' ').slice(1).join('')}
                    maxLength={14}
                    required
                  />
                </label>
                <label>
                  苗字のふりがな
                  <input
                    name="familyKana"
                    defaultValue={member.familyKana ?? ''}
                    maxLength={20}
                    placeholder="例：しまね"
                  />
                </label>
                <label>
                  名前のふりがな
                  <input
                    name="givenKana"
                    defaultValue={member.givenKana ?? ''}
                    maxLength={20}
                    placeholder="例：たろう"
                  />
                </label>
              </div>
              <label>
                学年
                <select name="grade" defaultValue={member.grade}>
                  <Options values={GRADES} labels={GRADE_LABELS} />
                </select>
              </label>
              <label>
                役職
                <select name="role" defaultValue={member.role}>
                  <Options values={ROLES} labels={ROLE_LABELS} />
                </select>
              </label>
              {viewerIsAdmin && (
                <label className="check">
                  <input type="checkbox" name="isAdmin" defaultChecked={member.isAdmin} />
                  {ADMIN_LABEL}（アプリの管理。役職と別に指定します）
                </label>
              )}
              <label>
                状態
                <select name="status" defaultValue={member.status}>
                  <Options values={MEMBER_STATUSES} labels={STATUS_LABELS} />
                </select>
              </label>
              <label>
                引退日（引退のとき。空なら今日）
                <input type="date" name="retiredOn" defaultValue={member.retiredOn ?? ''} />
              </label>
              <button type="submit" disabled={sending}>
                保存
              </button>
              <ConfirmButton
                label="再登録を許可する（スマホを替えたとき）"
                className="secondary"
                disabled={sending || !member.linked}
                onConfirm={() => void run('admin-reset-device', { memberId: member.id })}
              />
            </form>
            <DeleteMember member={member} sending={sending} run={run} />
          </>
        )}
      </Collapse>
    </li>
  );
}
