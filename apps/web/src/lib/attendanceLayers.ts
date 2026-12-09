// 出欠タブのカレンダーに重ねるもの（自分の出欠・部の予定）。端末ごとの好みなので、この端末のブラウザにだけ保存する
import { useSyncExternalStore } from 'react';

export type AttendanceLayers = { self: boolean; club: boolean };
export type AttendanceLayer = keyof AttendanceLayers;

const LAYERS_KEY = 'kyudo.attendance.layers';
const DEFAULT_LAYERS: AttendanceLayers = { self: true, club: true };

/** 変な値や、両方オフの値は、はじめの状態（両方オン）に戻す */
export function parseLayers(raw: string | null): AttendanceLayers {
  try {
    const value: unknown = raw === null ? null : JSON.parse(raw);
    if (typeof value === 'object' && value !== null) {
      const { self, club } = value as Record<string, unknown>;
      if (typeof self === 'boolean' && typeof club === 'boolean' && (self || club)) {
        return { self, club };
      }
    }
  } catch {
    // 読めなければ、はじめの状態
  }
  return DEFAULT_LAYERS;
}

/** 1つを入れ替える。両方オフにはできないので、最後の1つは消せない */
export function toggleLayer(layers: AttendanceLayers, layer: AttendanceLayer): AttendanceLayers {
  const next = { ...layers, [layer]: !layers[layer] };
  return next.self || next.club ? next : layers;
}

let cached: { raw: string | null; layers: AttendanceLayers } | null = null;
/** 保存できない端末でも、開いている間は切り替わるように覚えておく */
let memory: string | null = null;

function readRaw(): string | null {
  try {
    return localStorage.getItem(LAYERS_KEY) ?? memory;
  } catch {
    return memory;
  }
}

/** 同じ値なら同じ入れ物を返す（useSyncExternalStore が毎回別の値と見ないように） */
export function readLayers(): AttendanceLayers {
  const raw = readRaw();
  if (!cached || cached.raw !== raw) cached = { raw, layers: parseLayers(raw) };
  return cached.layers;
}

const listeners = new Set<() => void>();

export function saveLayers(layers: AttendanceLayers): void {
  memory = JSON.stringify(layers);
  try {
    localStorage.setItem(LAYERS_KEY, memory);
  } catch {
    // 保存できなくても、開いている間は切り替わる
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 今の重ね方。チップで変えると、すぐ反映される */
export const useAttendanceLayers = (): AttendanceLayers =>
  useSyncExternalStore(subscribe, readLayers);
