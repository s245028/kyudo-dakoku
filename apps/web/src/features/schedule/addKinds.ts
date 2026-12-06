export type AddKind = 'rest' | 'squad' | 'koma' | 'event';

export const ADD_KIND_LABELS: Record<AddKind, string> = {
  rest: '休み',
  squad: '強練',
  koma: '休講・補講',
  event: '行事',
};
