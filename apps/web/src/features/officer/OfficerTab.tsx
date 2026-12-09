import { DEFAULT_SETTINGS, type OfficerSection } from '@kyudo/core';
import type { Home, HomeData } from '../../lib/home.ts';
import { AppSettingsSection } from '../admin/AppSettingsSection.tsx';
import { AttendanceSection } from '../admin/AttendanceSection.tsx';
import { NoticeSection } from '../admin/NoticeSection.tsx';
import { PracticeTimesSection } from '../admin/PracticeTimesSection.tsx';
import { RosterSection } from '../admin/RosterSection.tsx';
import { YearlySection } from '../admin/YearlySection.tsx';
import { ExportSection } from '../export/ExportSection.tsx';
import { LineupSection } from '../lineup/LineupSection.tsx';
import { PenaltyManage } from '../penalties/PenaltyManage.tsx';
import { ScheduleSection } from '../schedule/ScheduleSection.tsx';
import { StatsSection } from '../stats/StatsSection.tsx';
import { SquadAttendanceSection } from '../admin/SquadAttendanceSection.tsx';
import { SquadStatsScreen } from '../squadStats/SquadStatsScreen.tsx';
import { isTournamentSection, SECTION_LABELS } from './sections.ts';
import { ClubTachiSection } from '../clubTachi/ClubTachiSection.tsx';
import { SelectionSection } from '../clubTachi/SelectionSection.tsx';
import { InventoryManageSection } from '../inventory/InventoryManageSection.tsx';
import { StocktakeSection } from '../inventory/StocktakeSection.tsx';

export type OfficerTabProps = {
  today: string;
  /** 見ている人と、できること。管理者ログインの `memberId` は null */
  viewer: {
    memberId: string | null;
    administers: boolean;
    /** 主将の代わりに、毎日の仕事（連絡の承認・出欠の判定・名簿・練習の時間）ができるか */
    runsDaily: boolean;
    /** 連絡と授業のコマを入れられるか（主務は入れるだけで、承認はしない） */
    entersNotices: boolean;
    isAdmin: boolean;
    /** 選考の作成・設定・メンバーの印を変えられるか（副務は見るだけ） */
    managesSelections: boolean;
    /** 立ちの記録係か */
    recordsClubTachi: boolean;
    /** 備品の管理（棚卸の開始・確定・置き場所など）ができるか */
    managesInventory: boolean;
  };
  section: OfficerSection;
  settings: HomeData['settings'];
  onHome: (home: Home) => void;
  /** ほかの項目を開く（出欠の判定から連絡の承認へ移るときに使う） */
  onOpenSection: (section: OfficerSection) => void;
  /** 一覧を、「大会」の段で開く（上の帯の「‹ 大会」） */
  onOpenTournament: () => void;
  /** 役職メニューを開く（「‹ 役職メニュー」） */
  onOpenMenu: () => void;
};

/** 役職のある人の画面。左上の3本線から項目を選ぶ */
export function OfficerTab(props: OfficerTabProps) {
  return (
    <>
      {isTournamentSection(props.section) && (
        <nav className="crumbs" aria-label="いまの場所">
          <button type="button" className="crumbs-back" onClick={props.onOpenTournament}>
            ‹ 大会
          </button>
          <span>役職の項目 › 大会 › {SECTION_LABELS[props.section]}</span>
        </nav>
      )}
      {/* 罰の管理と立ち順は、右に操作のボタンがある自分の見出しを持つ */}
      {props.section !== 'penalties' &&
        props.section !== 'inventory' &&
        props.section !== 'stocktake' &&
        props.section !== 'lineup' &&
        props.section !== 'squadLineup' && (
          <h2 className="section-title">{SECTION_LABELS[props.section]}</h2>
        )}
      <SectionContent {...props} />
    </>
  );
}

function SectionContent({
  section,
  today,
  viewer,
  settings,
  onHome,
  onOpenSection,
  onOpenMenu,
}: OfficerTabProps) {
  switch (section) {
    case 'notices':
      return (
        <NoticeSection
          today={today}
          onHome={onHome}
          canReview={viewer.runsDaily}
          canEnter={viewer.entersNotices}
          canEnterPast={viewer.runsDaily}
        />
      );
    case 'lineup':
      return <LineupSection />;
    case 'squadLineup':
      return <LineupSection startOnSquad />;
    case 'squadStats':
      return <SquadStatsScreen today={today} />;
    case 'squadAttendance':
      return <SquadAttendanceSection today={today} standalone />;
    case 'squadSchedule':
      return <ScheduleSection today={today} canEditPast={viewer.administers} squadOnly />;
    case 'clubTachi':
      return <ClubTachiSection today={today} />;
    case 'selections':
      return (
        <SelectionSection
          today={today}
          manageable={viewer.managesSelections}
          canRecord={viewer.recordsClubTachi}
        />
      );
    case 'attendance':
      return (
        <AttendanceSection
          today={today}
          judgeStartDate={settings.judgeStartDate ?? null}
          onOpenNotices={() => onOpenSection('notices')}
        />
      );
    case 'penalties':
      return (
        <PenaltyManage
          viewer={{ memberId: viewer.memberId, admin: viewer.isAdmin }}
          today={today}
          doublingDays={settings.penaltyDoublingDays}
          leaderMultiplier={
            settings.leaderPenaltyMultiplier ?? DEFAULT_SETTINGS.leaderPenaltyMultiplier
          }
          onHome={onHome}
        />
      );
    case 'clubSchedule':
      return <ScheduleSection today={today} canEditPast={viewer.administers} />;
    case 'roster':
      return <RosterSection viewerIsAdmin={viewer.isAdmin} onHome={onHome} />;
    case 'stats':
      return <StatsSection today={today} />;
    case 'export':
      return <ExportSection today={today} canExportData={viewer.runsDaily} />;
    case 'practiceTimes':
      return <PracticeTimesSection />;
    case 'appSettings':
      return <AppSettingsSection onHome={onHome} />;
    case 'inventory':
      return (
        <InventoryManageSection
          onOpenMenu={onOpenMenu}
          onOpenStocktake={() => onOpenSection('stocktake')}
        />
      );
    case 'stocktake':
      return (
        <StocktakeSection
          onBack={viewer.managesInventory ? () => onOpenSection('inventory') : onOpenMenu}
          backLabel={viewer.managesInventory ? '備品の管理' : '役職メニュー'}
        />
      );
    case 'yearly':
      return <YearlySection today={today} onHome={onHome} />;
  }
}
