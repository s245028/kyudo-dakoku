import {
  toPracticeDate,
  type ClubRound,
  type LineupPart,
  type LineupRoster,
  type Selection,
  type SelectionMember,
  type TrainingKind,
} from '@kyudo/core';
import { forget } from './prefetch.ts';
import { loadDirectory, read } from './queries.ts';
import { supabase } from './supabase.ts';

export type StoredClubRound = ClubRound & {
  revision: number;
  updatedAt: string;
  updatedBy: string | null;
};

export type StoredSelection = Selection & {
  revision: number;
  updatedAt: string;
  updatedBy: string | null;
};

export const loadClubRounds = (from: string, to = from) =>
  read<StoredClubRound[]>(() =>
    supabase()
      .from('club_tachi_rounds')
      .select(
        'date:practice_date, part, tachi:tachi_no, round:round_no, supplemental, archers, revision, updatedAt:updated_at, updatedBy:updated_by',
      )
      .gte('practice_date', from)
      .lte('practice_date', to)
      .order('practice_date')
      .order('part')
      .order('tachi_no')
      .order('round_no'),
  );

type SelectionRow = Omit<StoredSelection, 'members'>;
type MemberRow = {
  selectionId: string;
  memberId: string;
  hasReason: boolean;
  /** 読めるのは選考を扱う人と本人だけ。ほかの人には null */
  reason: string | null;
  /** 読めるのは選考を扱う人だけ。ほかの人には false */
  selected: boolean;
};

/** 選考を覚えておくときのキー（出欠タブの次の大会・期間の帯が使う） */
export const SELECTIONS_KEY = 'selections';

/** 選考を保存・削除したあと、覚えてある古い選考を捨てる（出欠タブが、新しい大会・期間を読み直す） */
export const forgetSelections = () => forget(SELECTIONS_KEY);

export async function loadSelections(): Promise<StoredSelection[]> {
  const [rows, directory] = await Promise.all([
    read<SelectionRow[]>(() =>
      supabase()
        .from('selections')
        .select(
          'id, groupId:group_id, groupName:group_name, name, gender, from:date_from, to:date_to, countShots:count_shots, requiredShots:required_shots, places, includeCompleted:include_completed, supplementUntil:supplement_until, memo, tournaments, trainingFrom:training_from, starters, announceOn:announce_on, revision, updatedAt:updated_at, updatedBy:updated_by',
        )
        .order('date_from', { ascending: false }),
    ),
    loadDirectory(),
  ]);
  if (rows.length === 0) return [];
  // 理由と印を隠すため、表は直接読まず、関数で読む
  const members = await read<MemberRow[]>(() => supabase().rpc('selection_member_list'));
  const byId = new Map(directory.map((person) => [person.id, person]));
  return rows.map((row) => ({
    ...row,
    members: members
      .filter((member) => member.selectionId === row.id)
      .flatMap((member): SelectionMember[] => {
        const person = byId.get(member.memberId);
        return person
          ? [
              {
                memberId: member.memberId,
                name: person.name,
                gender: person.gender,
                reason: member.reason,
                hasReason: member.hasReason,
                selected: member.selected,
              },
            ]
          : [];
      }),
  }));
}

/** 公開された立ち順。強練の立ち順には、並べ方・入れ替えの記録・登録メンバーが付く（記録をする人にだけ） */
export type PublishedClubLineup = {
  part: LineupPart;
  groups: string[][];
  training: TrainingKind | null;
  roster: LineupRoster | null;
};

type PublishedRow = {
  part: LineupPart;
  format: string;
  training: TrainingKind | null;
  roster: LineupRoster | null;
  groups: { id: string }[][];
};

export async function loadPublishedClubLineups(date: string): Promise<PublishedClubLineup[]> {
  const rows = await read<
    {
      part: LineupPart;
      groups: string[][];
      training: TrainingKind | null;
      roster: LineupRoster | null;
    }[]
  >(() =>
    supabase()
      .from('lineups')
      .select('part, groups, training, roster:training_roster')
      .eq('practice_date', date)
      .eq('format', 'groups')
      .eq('published', true),
  );
  if (rows.length || date !== toPracticeDate(new Date())) return rows;
  // 副務は立ち順の表を直接読めない。今日の公開分だけ、部員用の関数から写す。
  const published = await read<PublishedRow[]>(() => supabase().rpc('published_lineups'));
  return published
    .filter((lineup) => lineup.format === 'groups')
    .map((lineup) => ({
      part: lineup.part,
      groups: lineup.groups.map((group) => group.map((person) => person.id)),
      training: lineup.training,
      roster: lineup.roster,
    }));
}
