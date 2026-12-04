const STEPS = ['だれを', 'どう並べる', '直して保存'] as const;

/** 進み具合。終わった段は ✓、いまの段は緑の丸、まだの段は灰色。`current` は 1〜3 */
export function LineupSteps({ current }: { current: 1 | 2 | 3 }) {
  return (
    <ol className="lineup-steps" aria-label="進み具合">
      {STEPS.map((label, index) => {
        const number = index + 1;
        const state = number < current ? 'done' : number === current ? 'now' : 'next';
        return (
          <li key={label} data-state={state} aria-current={state === 'now' ? 'step' : undefined}>
            <span className="lineup-step-mark" aria-hidden="true">
              {state === 'done' ? '✓' : number}
            </span>
            {label}
          </li>
        );
      })}
    </ol>
  );
}
