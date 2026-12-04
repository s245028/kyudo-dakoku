import type { HitCategory, Shot } from '@kyudo/core';

/** カードの並び。自練、射込み、立ちの順 */
export const CARD_ORDER: readonly HitCategory[] = ['self', 'drill', 'standing'];

const SHOT_NAMES = { hit: '中り', miss: '外れ', none: '未入力' };

/** 一射の読み上げ用の名前 */
export const nameOf = (shot: Shot) =>
  shot === 1 ? SHOT_NAMES.hit : shot === 0 ? SHOT_NAMES.miss : SHOT_NAMES.none;
