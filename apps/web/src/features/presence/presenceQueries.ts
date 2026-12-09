import { callFunction } from '../../lib/api.ts';

export type Present = {
  member_id: string;
  name: string;
  since: string;
  gender: 'male' | 'female';
  spot: number | null;
  spot_placed_at: string | null;
};

/** 道場タブが先に読んでおく（隣の面に見せるため）ときの、キャッシュのキー */
export const PRESENCE_KEY = 'presence';

export const loadPresence = async () => ({ present: await callFunction<Present[]>('presence') });
