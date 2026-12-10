import { useCallback, useEffect, useRef, useState } from 'react';
import { callAction, messageOf } from '../../lib/api.ts';
import type { Home, HomeData, HomeView } from '../../lib/home.ts';
import { ClubPenaltyStatus } from './ClubPenaltyStatus.tsx';
import { failureFeedback, successFeedback } from './feedback.ts';
import { PublishedLineups } from '../lineup/PublishedLineups.tsx';
import { SquadStatsLink } from '../squadStats/SquadStatsLink.tsx';
import { currentPosition, type ScanPosition } from './position.ts';
import { ResultCard } from './ResultCard.tsx';
import type { ScanOutcome, ScanResponse } from './scanResult.ts';
import { TodayCard } from './TodayCard.tsx';
import { useQrScanner } from './useQrScanner.ts';

type ScanTabProps = {
  home: HomeData;
  view: HomeView;
  /** このタブを表示している */
  active: boolean;
  onHome: (home: Home) => void;
  onShowPenalties: () => void;
  /** 「出欠」の欠席・遅刻の連絡へ移る */
  onShowNotices: () => void;
};

type Phase = { type: 'scanning' } | { type: 'sending' } | ScanOutcome;

function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => !document.hidden);
  useEffect(() => {
    const update = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  return visible;
}

export function ScanTab(props: ScanTabProps) {
  const { home, view, active, onHome, onShowPenalties, onShowNotices } = props;
  const [phase, setPhase] = useState<Phase>({ type: 'scanning' });
  /** 入室したあとは、押したときだけカメラを開く */
  const [wantedWhenInRoom, setWantedWhenInRoom] = useState<boolean | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const positionRef = useRef<Promise<ScanPosition | null> | null>(null);
  const visible = usePageVisible();
  const { approved } = home.member;
  const inRoom = Boolean(view.inRoomSince);
  // 入室・退室の状態が変わったら、押した記録は無効（入室したあとは、また閉じる）
  const cameraWanted = wantedWhenInRoom === inRoom;
  const cameraClosed = inRoom && !cameraWanted && phase.type === 'scanning';
  const scanning = approved && active && visible && phase.type === 'scanning' && !cameraClosed;
  const { requiresLocation } = home.settings;

  // アプリを開き直したら、前の結果を閉じてカメラに戻る
  useEffect(() => {
    const reset = () => {
      if (!document.hidden) {
        setPhase((current) => (current.type === 'sending' ? current : { type: 'scanning' }));
      }
    };
    document.addEventListener('visibilitychange', reset);
    return () => document.removeEventListener('visibilitychange', reset);
  }, []);

  // 読み取りと並行して位置を取る
  useEffect(() => {
    positionRef.current = scanning && requiresLocation ? currentPosition() : null;
  }, [scanning, requiresLocation]);

  const send = useCallback(
    async (qr: string) => {
      setPhase({ type: 'sending' });
      try {
        const position = await positionRef.current;
        const reply = await callAction<{ scan: ScanResponse; home: Home }>('scan', {
          qr,
          position,
        });
        successFeedback(reply.scan.kind === 'in');
        setPhase({ type: 'recorded', scan: reply.scan });
        onHome(reply.home);
      } catch (cause) {
        failureFeedback();
        setPhase({ type: 'failed', message: messageOf(cause) });
      }
    },
    [onHome],
  );

  const cameraError = useQrScanner(videoRef, scanning, (qr) => void send(qr));
  const showCamera =
    approved && (phase.type === 'sending' || (phase.type === 'scanning' && !cameraClosed));
  /** 次に読み取ると記録されるもの */
  const next = view.inRoomSince ? '退室' : '入室';

  return (
    <>
      {!approved && (
        <p className="notice">
          <strong>主将・副将の承認待ちです。</strong>
          <br />
          承認されると、ここから打刻できるようになります。先に右上の歯車の「設定」で授業のコマを入力しておいてください。
        </p>
      )}
      <TodayCard
        view={view}
        onShowPenalties={onShowPenalties}
        noticeLeadMinutes={home.settings.noticeLeadMinutes}
        onShowNotices={approved ? onShowNotices : undefined}
      />
      {approved && (
        <PublishedLineups
          memberId={home.member.id}
          active={active}
          mode={inRoom ? 'board' : 'band'}
        />
      )}
      {approved && <SquadStatsLink today={view.today} />}
      {approved && (
        <ClubPenaltyStatus
          viewerId={home.member.id}
          today={view.today}
          doublingDays={home.settings.penaltyDoublingDays}
          judgeStartDate={home.settings.judgeStartDate ?? null}
          onShowPenalties={onShowPenalties}
        />
      )}
      {approved && cameraClosed && (
        <button type="button" className="next-scan" onClick={() => setWantedWhenInRoom(inRoom)}>
          退室する（QRを読む）
        </button>
      )}
      {showCamera && <p className="scanner-heading">{next}の読み取り</p>}
      <div className="scanner" hidden={!showCamera}>
        <video ref={videoRef} playsInline muted />
        <div className="scanner-frame" />
      </div>
      {showCamera && (
        <p className="scanner-message">
          {phase.type === 'sending'
            ? '記録しています…'
            : (cameraError ?? '入口のQRコードを枠に合わせてください')}
        </p>
      )}
      {showCamera && cameraError && (
        <button type="button" className="secondary" onClick={() => location.reload()}>
          カメラをもう一度起動する
        </button>
      )}
      {phase.type !== 'scanning' && phase.type !== 'sending' && (
        <>
          <ResultCard
            outcome={phase}
            memberName={home.member.name}
            today={view.today}
            judgeStartDate={home.settings.judgeStartDate ?? null}
            onUndone={(updated) => {
              setPhase({ type: 'undone' });
              onHome(updated);
            }}
          />
          <button
            type="button"
            className="next-scan"
            onClick={() => {
              setWantedWhenInRoom(inRoom);
              setPhase({ type: 'scanning' });
            }}
          >
            {phase.type === 'failed' ? 'もう一度読み取る' : `${next}する（QRを読む）`}
          </button>
        </>
      )}
    </>
  );
}
