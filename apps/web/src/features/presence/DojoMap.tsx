import { DOJO_SPOT_CAPACITY, DOJO_SPOT_ORDER, type DojoLayout, type DojoPerson } from '@kyudo/core';

/** 名札。縦書きで、苗字と名前をつなげる */
const tagName = (name: string) => name.replace(/\s+/g, '');

function Tag({
  person,
  index,
  self,
  moving,
  onPress,
}: {
  person: DojoPerson;
  /** 的の中の順（0 が1人目） */
  index: number;
  self: boolean;
  moving: boolean;
  onPress: () => void;
}) {
  const kind = self ? 'self' : index > 0 ? 'second' : 'first';
  return (
    <button
      type="button"
      className="dojo-tag"
      data-kind={kind}
      data-moving={moving || undefined}
      aria-label={`${person.name}を動かす`}
      onClick={(event) => {
        // 的を押したことにしない
        event.stopPropagation();
        onPress();
      }}
    >
      <span>{tagName(person.name)}</span>
    </button>
  );
}

/** 星的。白い面の真ん中に黒い丸 */
function Target() {
  return (
    <svg className="dojo-target" viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="14" />
      <circle cx="16" cy="16" r="5.5" />
    </svg>
  );
}

/**
 * 的の配置図。的ごとに1枚の縦長のタイルを、9 8 7 … 1 の順に左から並べる。
 * タイルを押すと自分（動かす人を選んでいれば、その人）をそこに置き、置いてある人の札を押すと、その人を動かす相手に選ぶ
 */
export function DojoMap({
  layout,
  selfId,
  movingId,
  onSpot,
  onPerson,
}: {
  layout: DojoLayout;
  selfId: string | null;
  movingId: string | null;
  onSpot: (spot: number) => void;
  onPerson: (person: DojoPerson) => void;
}) {
  return (
    <div className="dojo-map" role="group" aria-label="的の配置">
      {DOJO_SPOT_ORDER.map((spot) => {
        const people = layout.spots.get(spot) ?? [];
        const full = people.length >= DOJO_SPOT_CAPACITY;
        const mine = people.some((person) => person.memberId === selfId);
        return (
          <div
            key={spot}
            role="button"
            tabIndex={0}
            className="dojo-spot"
            data-used={people.length > 0 || undefined}
            data-full={(full && !mine) || undefined}
            aria-label={`${spot}番の的${people.length ? `（${people.map((person) => person.name).join('・')}）` : ''}`}
            onClick={() => onSpot(spot)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onSpot(spot);
              }
            }}
          >
            <span className="dojo-number">{spot}</span>
            <Target />
            <span className="dojo-tags">
              {people.map((person, index) => (
                <Tag
                  key={person.memberId}
                  person={person}
                  index={index}
                  self={person.memberId === selfId}
                  moving={person.memberId === movingId}
                  onPress={() => onPerson(person)}
                />
              ))}
            </span>
          </div>
        );
      })}
    </div>
  );
}
