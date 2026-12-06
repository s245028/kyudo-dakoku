import type { GroupSize, LineupFormat, TrainingKind } from '@kyudo/core';
import type { CandidateMode } from './candidates.ts';

/** どの区分を並べるか */
export const ARRANGE_TARGETS = ['both', 'first', 'second'] as const;
export type ArrangeTarget = (typeof ARRANGE_TARGETS)[number];

export const ARRANGE_TARGET_LABELS: Record<ArrangeTarget, string> = {
  both: '前半と後半',
  first: '前半だけ',
  second: '後半だけ',
};

/** 並べる順。`recent3` は直近3日の練習、`last` はいちばん直近の立ちの的中率 */
export const ORDER_KINDS = ['usual', 'recent3', 'last', 'training'] as const;
export type OrderKind = (typeof ORDER_KINDS)[number];

export const ORDER_LABELS: Record<OrderKind, { title: string; note: string; short: string }> = {
  usual: { title: 'いつもの順', note: '学年の上から・遅刻は後ろ', short: 'いつもの順' },
  recent3: {
    title: '的中率：直近3日の練習',
    note: '今日を含めず、練習した直近3日分の的中を合わせた率',
    short: '的中率：直近3日',
  },
  last: {
    title: '的中率：いちばん直近の立ち',
    note: '部の立ちの記録の、最後の1回',
    short: '的中率：直近の立ち',
  },
  training: {
    title: '強練',
    note: 'スタメン・控えを決まった立ちに置き、残りの部員を後ろに並べる',
    short: '強練',
  },
};

/** 強練で「その他の部員」を並べる順 */
export const REST_ORDERS = ['usual', 'recent3'] as const;
export type RestOrder = (typeof REST_ORDERS)[number];
export const REST_ORDER_LABELS: Record<RestOrder, string> = {
  usual: 'いつもの順',
  recent3: '的中率',
};

/** 強練で並べる人 */
export const TRAINING_SCOPE_LABELS = { all: '部員全員', members: '団体メンバーだけ' } as const;
export type TrainingScope = keyof typeof TRAINING_SCOPE_LABELS;

export type ArrangeSettings = {
  target: ArrangeTarget;
  format: LineupFormat;
  mode: CandidateMode;
  order: OrderKind;
  genderSplit: boolean;
  groupSize: GroupSize;
  /** 強練：部員全員か、団体メンバーだけか */
  trainingScope: TrainingScope;
  /** 強練で団体メンバーだけのとき（男子・女子・男女合同） */
  trainingMembers: Exclude<TrainingKind, 'all'>;
  /** 強練で、その他の部員を並べる順 */
  restOrder: RestOrder;
};
