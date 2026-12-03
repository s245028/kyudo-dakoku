import type { JoinDay, KomaRequestDay, NoticeDay } from '@kyudo/core';
import { useAction } from '../../lib/useAction.ts';
import type { Home } from '../../lib/home.ts';
import { DeadlineRules } from './DeadlineRules.tsx';
import { PracticeDayRow } from './PracticeDayRow.tsx';

type UpcomingDaysCardProps = {
  retired: boolean;
  noticeDays: NoticeDay[];
  komaDays: KomaRequestDay[];
  /** 引退した人の、参加の登録の対象になる日 */
  joinDays: JoinDay[];
  noticeLeadMinutes: number;
  onChanged: (home: Home) => void;
};

/** これからの練習日を全部並べる。欠席・遅刻の連絡と、引退した人の参加の登録をする。 */
export function UpcomingDaysCard(props: UpcomingDaysCardProps) {
  const { retired, noticeDays, komaDays, joinDays, noticeLeadMinutes, onChanged } = props;
  const action = useAction();
  const days = retired ? joinDays : noticeDays;

  const run = (name: string, params: object) =>
    action.run<{ home: Home }>(name, params, ({ home }) => onChanged(home));

  return (
    <section className="practice-days">
      <h3>{retired ? '参加する練習日' : '欠席・遅刻の連絡'}</h3>
      <DeadlineRules retired={retired} noticeLeadMinutes={noticeLeadMinutes} />
      <p className="form-error" role="alert">
        {action.error}
      </p>
      {days.length === 0 && <p className="empty">対象の練習日はありません</p>}
      <ul>
        {days.map((day) => (
          <PracticeDayRow
            key={day.date}
            day={day}
            join={joinDays.find((candidate) => candidate.date === day.date)}
            notice={noticeDays.find((candidate) => candidate.date === day.date)}
            komaDay={komaDays.find((candidate) => candidate.date === day.date)}
            sending={action.sending}
            run={run}
          />
        ))}
      </ul>
    </section>
  );
}
