import {
  DIAL_FINE_STEP,
  DIAL_MINUTE_STEP,
  hourOptions,
  initialDialTime,
  minuteOptions,
  shiftTime,
  toMinutes,
  withHour,
  withMinute,
  type ClockTime,
  type DialRange,
} from '@kyudo/core';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { MOTION_MS, motionMs } from '../lib/motion.ts';
import { useDirectInput } from '../lib/useDirectInput.ts';
import { useExitTransition } from '../lib/useExitTransition.ts';

/** 数字を長押しして、1分きざみにするまでの時間（ミリ秒） */
const LONG_PRESS_MS = 500;
/** 長押しの間に、指がこれより動いたらスクロールとみなす（px） */
const LONG_PRESS_SLOP = 8;
/** スクロールが止まったとみなすまでの時間（ミリ秒） */
const SETTLE_MS = 90;
const ARROW_STEP_MINUTES = 1;
const PAGE_STEP_MINUTES = 5;
const HOUR_MINUTES = 60;

type WheelItem = { value: number; selectable: boolean };

/** 縦に並べた数字。スクロールで止まった所が選ばれる。読み上げと矢印キーは、この枠が受け持つ */
function Wheel({
  items,
  selected,
  label,
  min,
  max,
  onPick,
  onStep,
  onLongPress,
}: {
  items: WheelItem[];
  selected: number;
  label: string;
  min: number;
  max: number;
  onPick: (value: number) => void;
  /** 矢印キー。`direction` は 1 か -1、`page` は PageUp/PageDown */
  onStep: (direction: 1 | -1, page: boolean) => void;
  onLongPress?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const settleTimer = useRef(0);
  const pressTimer = useRef(0);
  const pressFrom = useRef<{ x: number; y: number } | null>(null);
  const selectedIndex = Math.max(
    0,
    items.findIndex((item) => item.value === selected),
  );

  const rowHeight = () => ref.current?.querySelector('li')?.offsetHeight ?? 0;

  // 外から値が変わったとき（ほかの欄・ボタン・キー）に、その数字を真ん中へ
  useLayoutEffect(() => {
    const element = ref.current;
    const row = rowHeight();
    if (!element || row === 0) return;
    const top = selectedIndex * row;
    if (Math.abs(element.scrollTop - top) > 1) element.scrollTo({ top, behavior: 'instant' });
  }, [selectedIndex, items.length]);

  useEffect(
    () => () => {
      window.clearTimeout(settleTimer.current);
      window.clearTimeout(pressTimer.current);
    },
    [],
  );

  const cancelPress = () => {
    window.clearTimeout(pressTimer.current);
    pressFrom.current = null;
  };

  const onScroll = () => {
    cancelPress();
    window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(() => {
      const element = ref.current;
      const row = rowHeight();
      if (!element || row === 0) return;
      const index = Math.min(items.length - 1, Math.max(0, Math.round(element.scrollTop / row)));
      const item = items[index];
      if (item?.selectable && item.value !== selected) onPick(item.value);
      // 選べない数字で止まったら、いまの値に戻す
      else if (item && !item.selectable) {
        element.scrollTo({ top: selectedIndex * row, behavior: 'smooth' });
      }
    }, SETTLE_MS);
  };

  return (
    <div
      ref={ref}
      className="time-wheel"
      data-no-swipe
      role="spinbutton"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={selected}
      aria-valuetext={`${selected}`}
      onScroll={onScroll}
      onPointerDown={(event) => {
        if (!onLongPress) return;
        pressFrom.current = { x: event.clientX, y: event.clientY };
        pressTimer.current = window.setTimeout(onLongPress, LONG_PRESS_MS);
      }}
      onPointerMove={(event) => {
        const from = pressFrom.current;
        if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > LONG_PRESS_SLOP) {
          cancelPress();
        }
      }}
      onPointerUp={cancelPress}
      onPointerCancel={cancelPress}
      onKeyDown={(event) => {
        const direction = event.key === 'ArrowUp' || event.key === 'PageUp' ? -1 : 1;
        if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(event.key)) {
          event.preventDefault();
          onStep(direction, event.key.startsWith('Page'));
        }
      }}
    >
      <ul aria-hidden="true">
        {items.map((item, index) => (
          <li
            key={item.value}
            data-distance={Math.min(2, Math.abs(index - selectedIndex))}
            data-selected={index === selectedIndex}
            data-disabled={!item.selectable}
            onClick={() => item.selectable && onPick(item.value)}
          >
            {String(item.value).padStart(2, '0')}
          </li>
        ))}
      </ul>
    </div>
  );
}

const noop = () => undefined;

const DIAL_SEEN_KEY = 'kyudo.timeDial.seen';
/** 初めて開くまで、欄に「タップでダイヤル」と出す（端末ごと） */
let dialSeen = (() => {
  try {
    return localStorage.getItem(DIAL_SEEN_KEY) === '1';
  } catch {
    return false;
  }
})();
const markDialSeen = () => {
  dialSeen = true;
  try {
    localStorage.setItem(DIAL_SEEN_KEY, '1');
  } catch {
    // 覚えられなくても使える
  }
};

/**
 * 時刻の入力欄。欄を押すと、その下に時と分のダイヤルが開く。
 * フォームには `type="time"` と同じ `HH:MM`（空欄は空文字）で送る
 */
export function TimeField({
  name,
  label,
  defaultValue = '',
  required = false,
  min,
  max,
  presets,
  compact = false,
  likeField,
  afterField,
}: {
  name: string;
  /** 欄の上に出す名前。読み上げにも使う */
  label: string;
  defaultValue?: string | undefined;
  /** 必須なら空のまま送れず、「なし」も出さない */
  required?: boolean;
  min?: ClockTime | undefined;
  max?: ClockTime | undefined;
  /** よく使う時刻のボタン */
  presets?: ClockTime[] | undefined;
  /** 小さいダイヤル（3段）。同じ画面に欄が3つ以上あるときに使う */
  compact?: boolean;
  /** 空欄を開いたとき、この名前の欄の値から始める（直前の欄） */
  likeField?: string | undefined;
  /** 空欄を開いたとき、この名前の欄（開始）の1時間後から始める */
  afterField?: string | undefined;
}) {
  const labelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(defaultValue);
  /** ダイヤルが指している時刻。空欄を開いたときは、動かすまで欄に入れない */
  const [draft, setDraft] = useState<ClockTime>(defaultValue);
  const [open, setOpen] = useState(false);
  const [fine, setFine] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const direct = useDirectInput();
  const { mounted, shown } = useExitTransition(open, motionMs(MOTION_MS.sheet));
  const range: DialRange = { min, max };

  // フォームの「元に戻す」で、最初の値に戻す
  useEffect(() => {
    const form = field.current?.form;
    if (!form) return;
    const reset = () => {
      setValue(defaultValue);
      setDraft(defaultValue);
      setOpen(false);
      setInvalid(false);
    };
    form.addEventListener('reset', reset);
    return () => form.removeEventListener('reset', reset);
  }, [defaultValue]);

  const valueOf = (otherName?: string) => {
    if (!otherName) return undefined;
    const other = field.current?.form?.elements.namedItem(otherName);
    return other instanceof HTMLInputElement ? other.value : undefined;
  };

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    setFine(false);
    if (returnFocus) button.current?.focus();
  }, []);

  const commit = (next: ClockTime) => {
    setDraft(next);
    setValue(next);
    setInvalid(false);
  };

  // 外を押したら閉じる
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) close(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open, close]);

  // シートの中でも、開いたダイヤルが見える所まで動かす
  useEffect(() => {
    if (shown) panel.current?.scrollIntoView({ block: 'nearest' });
  }, [shown]);

  const toggle = () => {
    if (open) return close(false);
    if (value === '') {
      setDraft(
        initialDialTime({
          previous: valueOf(likeField),
          endAfter: valueOf(afterField),
          now: new Date(),
          range,
        }),
      );
    } else {
      setDraft(value);
    }
    markDialSeen();
    setOpen(true);
  };

  // PC は、キーボードで時と分を直接入れる（Tab で移動、上下キーで増減、Enter で確定）
  if (direct) {
    return (
      <div
        ref={root}
        className="time-field"
        data-direct="true"
        data-invalid={invalid}
        data-no-swipe
      >
        <span id={labelId} className="time-field-label">
          {label}
        </span>
        <input
          ref={field}
          className="time-field-native"
          type="time"
          name={name}
          value={value}
          required={required}
          min={min}
          max={max}
          aria-labelledby={labelId}
          onChange={(event) => commit(event.target.value)}
          onInvalid={() => setInvalid(true)}
        />
        {invalid && (
          <span role="alert" className="time-field-error">
            時刻を選んでください
          </span>
        )}
        {((presets && presets.length > 0) || !required) && (
          <div className="time-dial-presets">
            {presets?.map((preset) => (
              <button
                key={preset}
                type="button"
                className="time-chip"
                aria-pressed={value === preset}
                onClick={() => commit(preset)}
              >
                {preset}
              </button>
            ))}
            {!required && value !== '' && (
              <button type="button" className="time-chip" onClick={() => commit('')}>
                なし
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  const hour = Math.floor((toMinutes(draft) ?? 0) / HOUR_MINUTES);
  const minute = (toMinutes(draft) ?? 0) % HOUR_MINUTES;
  const hours = hourOptions(range);
  const minutes = minuteOptions(draft, { fine, range });

  return (
    <div
      ref={root}
      className="time-field"
      data-compact={compact}
      data-open={open}
      data-invalid={invalid}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation();
          close(true);
        }
      }}
    >
      <span id={labelId} className="time-field-label">
        {label}
      </span>
      <button
        ref={button}
        type="button"
        className="time-field-button"
        aria-labelledby={labelId}
        aria-expanded={open}
        onClick={toggle}
      >
        {value || <span className="time-field-empty">--:--</span>}
        {!dialSeen && <small className="time-field-hint">タップでダイヤル</small>}
      </button>
      {/* 必須のチェックは、ブラウザ標準のものを使うための、見えない欄。送る値もここ */}
      <input
        ref={field}
        className="time-field-value"
        name={name}
        value={value}
        required={required}
        tabIndex={-1}
        aria-hidden="true"
        autoComplete="off"
        onChange={noop}
        onInvalid={() => setInvalid(true)}
      />
      {invalid && (
        <span role="alert" className="time-field-error">
          時刻を選んでください
        </span>
      )}
      {mounted && (
        <div
          ref={panel}
          className={shown ? 'time-dial is-open' : 'time-dial'}
          role="group"
          aria-label={`${label}のダイヤル`}
        >
          {presets && presets.length > 0 && (
            <div className="time-dial-presets">
              {presets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className="time-chip"
                  aria-pressed={value === preset}
                  onClick={() => commit(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
          )}
          <div className="time-dial-wheels">
            <Wheel
              items={hours}
              selected={hour}
              label={`${label}の時`}
              min={0}
              max={23}
              onPick={(next) => commit(withHour(draft, next, range))}
              onStep={(direction) => commit(shiftTime(draft, direction * HOUR_MINUTES, range))}
            />
            <span className="time-dial-colon" aria-hidden="true">
              :
            </span>
            <Wheel
              items={minutes}
              selected={minute}
              label={`${label}の分`}
              min={0}
              max={59}
              onPick={(next) => commit(withMinute(draft, next, range))}
              onStep={(direction, page) =>
                commit(
                  withMinute(
                    draft,
                    Math.min(
                      59,
                      Math.max(
                        0,
                        minute + direction * (page ? PAGE_STEP_MINUTES : ARROW_STEP_MINUTES),
                      ),
                    ),
                    range,
                  ),
                )
              }
              onLongPress={() => setFine(true)}
            />
          </div>
          <p className="time-dial-hint">
            {fine
              ? `${DIAL_FINE_STEP}分きざみ`
              : `${DIAL_MINUTE_STEP}分きざみ（分を長押しで${DIAL_FINE_STEP}分きざみ）`}
          </p>
          <div className="time-dial-actions">
            {!required && (
              <button
                type="button"
                className="small secondary"
                onClick={() => {
                  setValue('');
                  setDraft('');
                  close(true);
                }}
              >
                なし
              </button>
            )}
            <button
              type="button"
              className="small"
              onClick={() => {
                if (value !== draft && draft !== '') commit(draft);
                close(true);
              }}
            >
              決める
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
