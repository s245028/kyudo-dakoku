import {
  canAdminister,
  canEnterNotices,
  canRunDailyDuties,
  canCorrectHits,
  canRecordClubTachi,
  canManageInventory,
  canManagePenalties,
  canManageSelections,
  officerSections,
  PART_LABELS,
  type OfficerSection,
  roleLabels,
  toClockTime,
  waitingCount,
} from '@kyudo/core';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Header } from './components/Header.tsx';
import { DoneCheck } from './components/DoneCheck.tsx';
import { SlideScreen } from './components/SlideScreen.tsx';
import { AttendanceTab } from './features/calendar/AttendanceTab.tsx';
import { TabBar } from './components/TabBar.tsx';
import type { TabId } from './components/tabs.ts';
import { HitsTab } from './features/hits/HitsTab.tsx';
import { LazyOfficerTab } from './features/officer/LazyOfficerTab.tsx';
import { OfficerMenu } from './features/officer/OfficerMenu.tsx';
import { PendingList } from './features/officer/PendingList.tsx';
import { pendingItems, sectionCounts } from './features/officer/pending.ts';
import { PenaltyTab } from './features/penalties/PenaltyTab.tsx';
import { DojoTab } from './features/presence/DojoTab.tsx';
import { SettingsScreen, type ProfilePage } from './features/profile/SettingsScreen.tsx';
import { ScanTab } from './features/scan/ScanTab.tsx';
import { currentBrowser } from './lib/browser.ts';
import { startDraftSync } from './lib/hitSync.ts';
import { useAppBadge } from './lib/useAppBadge.ts';
import { describeHome, totalRemaining, type Home, type HomeData } from './lib/home.ts';
import { useOfficerNavigation, type ViewId } from './lib/useOfficerNavigation.ts';
import { usePenaltyCleared } from './lib/usePenaltyCleared.ts';
import { useUnassignedPenalties } from './lib/useUnassignedPenalties.ts';

type MainScreenProps = {
  home: HomeData;
  now: Date;
  initialTab: TabId;
  error: string | null;
  onHome: (home: Home) => void;
  onRefresh: () => void;
};

const MEMBER_TABS: TabId[] = ['scan', 'presence', 'hits', 'penalty', 'me'];

export function MainScreen(props: MainScreenProps) {
  const { home, now, error, onHome, onRefresh } = props;
  const view = describeHome(home, now);
  const { member } = home;
  const sections = officerSections(member);
  const officer = sections.length > 0;
  const administers = canAdminister(member);
  const runsDaily = canRunDailyDuties(member);
  const pending = {
    notices: runsDaily ? (home.pendingNotices ?? 0) : 0,
    members: runsDaily ? (home.pendingMembers ?? 0) : 0,
  };
  const navigation = useOfficerNavigation(props.initialTab, sections, pending);
  // 設定は、開いたときの画面の回数を覚えておく。タブを選ぶか通知で開き直すと回数が変わり、閉じる。
  // 登録した直後は、「授業のコマ」を開いておく
  const [settingsAt, setSettingsAt] = useState<number | null>(props.initialTab === 'me' ? 0 : null);
  const settingsOpen = settingsAt === navigation.visit;
  const [firstPage, setFirstPage] = useState<ProfilePage | null>(
    props.initialTab === 'me' ? 'koma' : null,
  );
  // 役職の画面を開いたまま役職がなくなったら、打刻の画面を出す
  const current = navigation.view === 'officer' && !officer ? 'scan' : navigation.view;
  const tab = current;
  const cleared = usePenaltyCleared(totalRemaining(view.penalties));
  const managesPenalties = canManagePenalties(member);
  const tasks = useUnassignedPenalties(
    managesPenalties,
    view.today,
    home.settings.penaltyDoublingDays,
    home,
  );
  const counts = { ...pending, tasks: tasks ?? 0 };
  const waiting = waitingCount(member, counts);
  // 罰を数え終えるまでは、アイコンの数字を変えない
  useAppBadge(tasks === null ? null : waiting);
  // 通信が切れている間に入れた的中は、開き直したときにも送る
  useEffect(() => startDraftSync(), []);
  const main = useRef<HTMLElement>(null);
  // 画面を切り替えたら、上から見せる
  useLayoutEffect(() => {
    main.current?.scrollTo(0, 0);
  }, [tab, navigation.visit, settingsOpen]);

  // 画面を切り替えるたびに、対応を待っている数も読み直す
  function select(next: ViewId) {
    navigation.select(next);
    onRefresh();
  }
  function openSection(section: OfficerSection) {
    navigation.openSection(section);
    onRefresh();
  }

  const todayText = view.plan
    ? `今日：${view.plan.event?.title ?? PART_LABELS[view.plan.part]}（${view.plan.deadline}までに入室）`
    : view.retired
      ? '引退：今日は参加登録なし（判定しません）'
      : '今日は練習日ではありません';
  const state = !member.approved
    ? { label: '承認待ち', active: false }
    : view.inRoomSince
      ? { label: `在室中 ${toClockTime(view.inRoomSince)}〜`, active: true }
      : { label: '不在', active: false };

  return (
    <>
      <Header
        title={`${member.name} さん`}
        subtitle={todayText}
        role={roleLabels(member).join('・') || undefined}
        state={state}
        settings={{ open: settingsOpen, onOpen: () => setSettingsAt(navigation.visit) }}
        menu={
          officer
            ? {
                waiting,
                open: navigation.menuOpen,
                onOpen: () => navigation.openMenu(),
              }
            : undefined
        }
      />
      <div className="app-body">
        <main
          className={
            current === 'officer' &&
            (navigation.section === 'clubTachi' ||
              navigation.section === 'selections' ||
              navigation.section === 'squadLineup' ||
              navigation.section === 'lineup')
              ? 'app-main club-wide'
              : 'app-main'
          }
          ref={main}
        >
          {error && (
            <p className="notice" role="alert">
              {error}
            </p>
          )}
          {currentBrowser() === 'line' && (
            <p className="notice">
              LINEの中で開いています。このままだと、ホーム画面のアプリやいつものブラウザでは未登録になります。右上の歯車の「設定」から引き継ぎ番号を出して移してください。
            </p>
          )}
          {/* 打刻タブは、結果の表示を残すために隠すだけにする。出るたびにフェードする */}
          <div hidden={tab !== 'scan'} className="fade-in">
            <PendingList
              items={pendingItems(counts).filter((item) => sections.includes(item.section))}
              onOpen={openSection}
            />
            <ScanTab
              home={home}
              view={view}
              active={tab === 'scan' && !settingsOpen}
              onHome={onHome}
              onShowPenalties={() => select('penalty')}
              onShowNotices={() => select('me')}
            />
          </div>
          {/* タブを切り替えたら、中身がフェードして出る */}
          {tab !== 'scan' && (
            <div key={tab === 'officer' ? navigation.section : tab} className="fade-in">
              {tab === 'presence' && (
                <DojoTab
                  selfId={member.id}
                  selfName={member.name}
                  rules={home.rules}
                  canBuy={canManageInventory(member)}
                />
              )}
              {tab === 'hits' && (
                <HitsTab
                  viewer={{
                    memberId: member.id,
                    approved: member.approved,
                    canCorrect: canCorrectHits(member),
                    recordsClubTachi: canRecordClubTachi(member),
                  }}
                  startDate={home.settings.hitStartDate ?? null}
                  today={view.today}
                />
              )}
              {tab === 'penalty' && (
                <PenaltyTab
                  viewer={{ memberId: member.id, admin: member.isAdmin }}
                  mine={view.penalties}
                  today={view.today}
                  doublingDays={home.settings.penaltyDoublingDays}
                  onManage={managesPenalties ? () => openSection('penalties') : undefined}
                />
              )}
              {tab === 'me' && (
                <AttendanceTab
                  home={home}
                  view={view}
                  onHome={onHome}
                  onOpenSection={openSection}
                />
              )}
              {tab === 'officer' && (
                <LazyOfficerTab
                  today={view.today}
                  viewer={{
                    memberId: member.id,
                    administers,
                    runsDaily,
                    entersNotices: canEnterNotices(member),
                    isAdmin: member.isAdmin,
                    managesSelections: canManageSelections(member),
                    recordsClubTachi: canRecordClubTachi(member),
                    managesInventory: canManageInventory(member),
                  }}
                  section={navigation.section}
                  settings={home.settings}
                  onHome={onHome}
                  onOpenSection={openSection}
                  onOpenTournament={() => navigation.openMenu('tournament')}
                  onOpenMenu={() => navigation.openMenu()}
                />
              )}
            </div>
          )}
        </main>
      </div>
      <SlideScreen open={settingsOpen}>
        <SettingsScreen
          home={home}
          view={view}
          initialPage={firstPage}
          onHome={onHome}
          onClose={() => {
            setFirstPage(null);
            setSettingsAt(null);
          }}
        />
      </SlideScreen>
      <TabBar
        current={settingsOpen || tab === 'officer' ? null : tab}
        tabs={MEMBER_TABS}
        penaltyCount={totalRemaining(view.penalties)}
        onSelect={select}
      />
      <DoneCheck show={cleared} />
      <OfficerMenu
        open={navigation.menuOpen}
        level={navigation.menuLevel}
        today={view.today}
        sections={sections}
        selectionsViewOnly={!canManageSelections(member)}
        onLevel={navigation.setMenuLevel}
        current={tab === 'officer' ? navigation.section : null}
        counts={sectionCounts(counts)}
        onSelect={openSection}
        onClose={() => navigation.setMenuOpen(false)}
      />
    </>
  );
}
