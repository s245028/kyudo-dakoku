import {
  arrangeLineupWith,
  arrangeTraining,
  lineupColumnCount,
  type Lineup,
  type LineupPart,
  type Participant,
  type TrainingKind,
  type TrainingRosters,
} from '@kyudo/core';
import type { ArrangeSettings } from './lineupSettings.ts';

type PlanInput = {
  /** 並べる区分（画面に出ていて、⚙ で選ばれているもの） */
  parts: LineupPart[];
  settings: ArrangeSettings;
  /** 強練の並べ方の種類（全員・男子・女子） */
  trainingKind: TrainingKind;
  rosters: TrainingRosters;
  /** その区分で、選び方に合う参加者 */
  candidatesFor: (part: LineupPart) => Participant[];
  /** その区分に、強練の登録メンバーがいるか */
  hasRoster: (part: LineupPart) => boolean;
};

/** 立ちの数を「12人で3立ち」のように言う文。強練・男女で分ける・ふつうの3通り */
export function arrangeResultText(
  input: PlanInput & { twoParts: boolean; partLabel: (part: LineupPart) => string },
): string {
  const { settings, trainingKind, rosters, twoParts } = input;
  return input.parts
    .map((part) => {
      const people = input.candidatesFor(part);
      const prefix = twoParts ? `${input.partLabel(part)} ` : '';
      if (settings.order === 'training') {
        const count = input.hasRoster(part)
          ? arrangeTraining(people, trainingKind, rosters, { groupSize: settings.groupSize }).length
          : settings.trainingScope === 'all'
            ? lineupColumnCount('groups', people, settings.groupSize)
            : 0;
        return `${prefix}${people.length}人で${count}立ち`;
      }
      const columns = settings.genderSplit
        ? (['male', 'female'] as const).reduce(
            (sum, gender) =>
              sum +
              (people.some((entry) => entry.person.gender === gender)
                ? lineupColumnCount(
                    'groups',
                    people.filter((entry) => entry.person.gender === gender),
                    settings.groupSize,
                  )
                : 0),
            0,
          )
        : lineupColumnCount('groups', people, settings.groupSize);
      return `${prefix}${people.length}人で${columns}立ち`;
    })
    .join('、');
}

/**
 * 自動で並べた結果を、区分ごとに作る。強練の登録メンバーがいない区分は、
 * 「その他の部員だけ」を並べる設定のときだけ入る（それ以外は並べない）。
 */
export function planArrangement(
  input: PlanInput & {
    /** 強練の並べ方か */
    training: boolean;
    /** 的中率の順に並べるときの、部員ごとの的中率 */
    rates: ReadonlyMap<string, number | null> | null;
    /** いまの並びが公開中か（並べ直しても公開の状態は変えない） */
    isPublished: (part: LineupPart) => boolean;
  },
): Partial<Record<LineupPart, Lineup>> {
  const { settings, trainingKind, rosters, rates } = input;
  const order = rates ? ({ kind: 'rate', rates } as const) : ({ kind: 'usual' } as const);
  const changes: Partial<Record<LineupPart, Lineup>> = {};
  for (const part of input.parts) {
    const pool = input.candidatesFor(part);
    const published = input.isPublished(part);
    if (!input.training) {
      changes[part] = {
        format: settings.format,
        groups: arrangeLineupWith(settings.format, pool, {
          groupSize: settings.groupSize,
          order,
          genderSplit: settings.genderSplit,
        }),
        published,
        training: null,
        trainingRoster: null,
      };
    } else if (input.hasRoster(part)) {
      changes[part] = {
        format: 'groups',
        groups: arrangeTraining(pool, trainingKind, rosters, {
          groupSize: settings.groupSize,
          order,
        }),
        published,
        training: trainingKind,
        trainingRoster: rosters,
      };
    } else if (settings.trainingScope === 'all') {
      // 登録メンバーのいない区分は、その他の部員だけを、いつもの順（または的中率）で並べる
      changes[part] = {
        format: 'groups',
        groups: arrangeLineupWith('groups', pool, { groupSize: settings.groupSize, order }),
        published,
        training: null,
        trainingRoster: null,
      };
    }
  }
  return changes;
}
