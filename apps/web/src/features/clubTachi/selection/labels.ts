import { type Selection, type SelectionResult } from '@kyudo/core';

export const percent = (value: number | null) =>
  value === null ? '—' : `${(value * 100).toFixed(1)}%`;
export const statusLabel = (result: SelectionResult) =>
  result.status === 'remaining'
    ? `選考中 あと${result.remainingShots}射`
    : { finished: '終了', qualified: '下限OK', insufficient: '不足', supplementing: '補充中' }[
        result.status
      ];

export const genderLabel = (gender: Selection['gender']) =>
  gender === 'male' ? '男子' : gender === 'female' ? '女子' : '男女とも';
