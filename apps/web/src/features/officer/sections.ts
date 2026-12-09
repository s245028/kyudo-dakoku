import type { OfficerSection } from '@kyudo/core';

/** 役職の画面の項目の名前 */
export const SECTION_LABELS: Record<OfficerSection, string> = {
  notices: '連絡の承認',
  lineup: '立ち順',
  clubTachi: '立ちの記録',
  attendance: '出欠の判定',
  penalties: '罰の管理',
  clubSchedule: '部全体の予定',
  roster: '名簿',
  selections: '選考',
  squadStats: '強練のまとめ',
  squadLineup: '強練の立ち順',
  squadAttendance: '強練の出欠',
  squadSchedule: '強練の予定',
  stats: '集計',
  export: '書き出し',
  practiceTimes: '練習の時間',
  appSettings: 'アプリの設定',
  inventory: '備品の管理',
  stocktake: '棚卸',
  yearly: '代替わり・学年の繰り上げ',
};

/** 「大会」の段（2段目）に入れる項目 */
export const TOURNAMENT_SECTIONS: readonly OfficerSection[] = [
  'selections',
  'squadStats',
  'squadLineup',
  'squadAttendance',
  'squadSchedule',
];

export const isTournamentSection = (section: OfficerSection): boolean =>
  TOURNAMENT_SECTIONS.includes(section);

/** 2段目の項目のまとまり。`hint` は項目の下に出す小さな説明（強練の4つは出さない） */
export const TOURNAMENT_GROUPS: readonly {
  label: string;
  items: readonly { section: OfficerSection; hint?: string }[];
}[] = [
  {
    label: '大会の準備',
    items: [{ section: 'selections', hint: '大会と強練の設定・中りの集計・メンバーの発表' }],
  },
  {
    label: '強練',
    items: [
      { section: 'squadStats' },
      { section: 'squadLineup' },
      { section: 'squadAttendance' },
      { section: 'squadSchedule' },
    ],
  },
];

/** 強練の期間でないと使えない項目 */
export const TRAINING_PERIOD_ONLY: readonly OfficerSection[] = ['squadLineup', 'squadAttendance'];

/** 項目の一覧での分け方。`branch` のものは、押すと2段目へ進む */
export const SECTION_GROUPS: readonly {
  label: string;
  sections: readonly OfficerSection[];
  branch?: 'tournament';
}[] = [
  { label: '毎日', sections: ['notices', 'attendance', 'lineup', 'clubTachi', 'penalties'] },
  { label: '予定', sections: ['clubSchedule'] },
  { label: '大会', sections: TOURNAMENT_SECTIONS, branch: 'tournament' },
  { label: '部員と記録', sections: ['roster', 'stats', 'export', 'inventory', 'stocktake'] },
  { label: '設定', sections: ['practiceTimes', 'appSettings'] },
  { label: '年に1回ほど', sections: ['yearly'] },
];

/**
 * はじめて開くときの項目。承認を待つものがあれば先に出し、なければ毎日使う立ち順。
 * `allowed` はその人が開ける項目で、空でないこと。
 */
export function firstSection(
  allowed: readonly OfficerSection[],
  pending: { notices: number; members: number },
): OfficerSection {
  const preferred: OfficerSection[] = [
    ...(pending.notices > 0 ? (['notices'] as const) : []),
    ...(pending.members > 0 ? (['roster'] as const) : []),
    'lineup',
  ];
  return preferred.find((section) => allowed.includes(section)) ?? allowed[0] ?? 'lineup';
}
