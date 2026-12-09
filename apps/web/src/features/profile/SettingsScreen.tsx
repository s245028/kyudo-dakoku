import {
  canRunDailyDuties,
  canManagePenalties,
  GRADE_LABELS,
  WEEK_START_LABELS,
  type WeekStart,
  PUNCH_LABELS,
  ROLE_LABELS,
  roleLabels,
  STATUS_LABELS,
  toClockTime,
} from '@kyudo/core';
import { useLayoutEffect, useRef, useState } from 'react';
import { LITE_LABELS, useLiteLevel } from '../../lib/liteMode.ts';
import { saveWeekStart, useWeekStart } from '../../lib/weekStart.ts';
import type { Home, HomeData, HomeView } from '../../lib/home.ts';
import { AdminLogin } from '../register/AdminLogin.tsx';
import { TodayPunches } from '../scan/TodayPunches.tsx';
import { KomaForm } from './KomaForm.tsx';
import { LitePanel } from './LitePanel.tsx';
import { ICON_BADGE_NOTE } from './iconBadgeNote.ts';
import { NotificationCard } from './NotificationCard.tsx';
import { SignupSteps } from './SignupSteps.tsx';
import { TransferCard } from './TransferCard.tsx';

/** 設定の項目。押すと、その内容の画面を開く */
export type ProfilePage =
  'punches' | 'profile' | 'koma' | 'notification' | 'calendar' | 'lite' | 'transfer';

const PAGE_LABELS: Record<ProfilePage, string> = {
  punches: '今日の入退室',
  profile: '登録情報',
  koma: '授業のコマ',
  notification: '通知',
  calendar: 'カレンダーの週の始まり',
  lite: 'アプリの軽量化',
  transfer: '引き継ぎ番号',
};

/** 承認前は打刻できないので、入退室と通知は出さない */
const UNAPPROVED_PAGES: ProfilePage[] = ['profile', 'koma', 'calendar', 'lite', 'transfer'];
const APPROVED_PAGES: ProfilePage[] = [
  'punches',
  'profile',
  'koma',
  'notification',
  'calendar',
  'lite',
  'transfer',
];

type SettingsScreenProps = {
  home: HomeData;
  view: HomeView;
  /** 最初に開いておく項目。登録した直後は、授業のコマ */
  initialPage: ProfilePage | null;
  onHome: (home: Home) => void;
  /** 設定を閉じて、もとの画面に戻る */
  onClose: () => void;
};

/** 歯車から開く設定。自分の記録・登録情報・授業のコマ・通知・引き継ぎ番号 */
export function SettingsScreen({ home, view, initialPage, onHome, onClose }: SettingsScreenProps) {
  const [page, setPage] = useState(initialPage);
  const body = useRef<HTMLDivElement>(null);
  const { member } = home;

  // 項目を開いたり戻ったりしたら、上から見せる
  useLayoutEffect(() => {
    body.current?.scrollTo(0, 0);
  }, [page]);

  const weekStart = useWeekStart();
  const liteLevel = useLiteLevel();
  const lastPunch = view.todayPunches.at(-1);
  /** 項目を開かなくても分かるように、右に出す今の状態 */
  const summaries: Partial<Record<ProfilePage, string>> = {
    punches: lastPunch
      ? `${PUNCH_LABELS[lastPunch.kind]} ${toClockTime(lastPunch.at)}`
      : '記録なし',
    koma: home.koma ? (home.settings.komaLocked ? '確定済み' : '保存済み') : '未入力',
    calendar: weekStart === 'sunday' ? '日曜' : '月曜',
    lite: LITE_LABELS[liteLevel],
  };
  const signup = !member.approved && <SignupSteps komaSaved={home.koma !== null} />;

  const bar = (
    <div className="slide-bar">
      <button
        type="button"
        className="slide-back"
        onClick={() => (page ? setPage(null) : onClose())}
      >
        ‹ 戻る
      </button>
      <h1>{page ? PAGE_LABELS[page] : '設定'}</h1>
    </div>
  );

  if (!page) {
    return (
      <>
        {bar}
        <div ref={body} className="slide-body">
          <div className="slide-inner">
            {signup}
            <ul className="list menu-list">
              {(member.approved ? APPROVED_PAGES : UNAPPROVED_PAGES).map((id) => (
                <li key={id}>
                  <button type="button" className="menu-item" onClick={() => setPage(id)}>
                    {PAGE_LABELS[id]}
                    {summaries[id] && <span className="menu-summary">{summaries[id]}</span>}
                  </button>
                </li>
              ))}
            </ul>
            <AdminLogin />
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      {bar}
      <div ref={body} className="slide-body">
        <div className="slide-inner profile-page">
          {page === 'punches' && <TodayPunches punches={view.todayPunches} />}
          {page === 'profile' && <Registration member={member} />}
          {page === 'koma' && (
            <>
              {signup}
              <h2>授業のコマ（今学期）</h2>
              <KomaForm saved={home.koma} locked={home.settings.komaLocked} onSaved={onHome} />
              <p className="hint">
                授業があるコマにチェックします。5コマがある日は後半、ない日は前半の集合です。
                {member.approved && 'その日だけの休講・補講は、「出欠」タブの日付から申請します。'}
              </p>
            </>
          )}
          {page === 'notification' && (
            <NotificationCard
              description={[
                canRunDailyDuties(member)
                  ? '届いた連絡・申請・部員登録と、自分の分の承認・却下を知らせます。'
                  : '連絡・申請の承認と却下を知らせます。',
                member.role === 'vice' ? '罰の割り当て待ちも知らせます。' : '',
                // 数字を出す相手は、対応を待つものがある役職
                canRunDailyDuties(member) || canManagePenalties(member) ? ICON_BADGE_NOTE : '',
              ].join('')}
            />
          )}
          {page === 'calendar' && (
            <>
              <h2>カレンダーの週の始まり</h2>
              <div className="seg" role="group" aria-label="カレンダーの週の始まり">
                {(Object.keys(WEEK_START_LABELS) as WeekStart[]).map((id) => (
                  <button
                    key={id}
                    type="button"
                    className={id === weekStart ? 'seg-current' : undefined}
                    aria-pressed={id === weekStart}
                    onClick={() => saveWeekStart(id)}
                  >
                    {WEEK_START_LABELS[id]}
                  </button>
                ))}
              </div>
              <p className="hint">この端末のカレンダーの並びだけが変わります。</p>
            </>
          )}
          {page === 'lite' && <LitePanel />}
          {page === 'transfer' && <TransferCard />}
        </div>
      </div>
    </>
  );
}

function Registration({ member }: { member: HomeData['member'] }) {
  const rows = [
    ['名前', member.name],
    ['学生番号', member.studentNo],
    ['学年', GRADE_LABELS[member.grade]],
    ['役職', roleLabels(member).join('・') || ROLE_LABELS.member],
    ['状態', member.approved ? STATUS_LABELS[member.status] : '承認待ち'],
  ];

  return (
    <>
      <h2>登録情報</h2>
      <dl className="card profile">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
