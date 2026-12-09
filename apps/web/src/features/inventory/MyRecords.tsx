import {
  ADD_REASON_LABELS,
  canCancelUsage,
  USAGE_LEVEL_LABELS,
  type InventorySnapshot,
} from '@kyudo/core';
import { useMemo } from 'react';
import { sectionPathLabels, visibleStocks } from '@kyudo/core';
import { UnitNo } from './UnitNo.tsx';
import { dayHeading, shortDate } from './inventoryView.ts';
import type { useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];

function timeText(iso: string): string {
  const date = new Date(iso);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** 自分の記録：日ごとに、使った数と借りた物。その日のうちは取り消せる。自分が足した備品は別の見出し */
export function MyRecords({
  snapshot,
  selfName,
  sending,
  act,
}: {
  snapshot: InventorySnapshot;
  selfName: string | null;
  sending: boolean;
  act: Act;
}) {
  const labels = useMemo(() => sectionPathLabels(snapshot), [snapshot]);
  const rows = [
    ...snapshot.myUsage.map((usage) => ({
      key: `u${usage.id}`,
      at: usage.at,
      name: usage.itemName,
      unitNo: null as number | null,
      amount:
        usage.qty !== null
          ? `${usage.qty}${snapshot.items.find((item) => item.id === usage.itemId)?.unit ?? ''}`
          : usage.level
            ? `→ ${USAGE_LEVEL_LABELS[usage.level]}`
            : '',
      usage,
    })),
    ...snapshot.myLoans.map((loan) => ({
      key: `l${loan.id}`,
      at: loan.loanedAt,
      name: loan.itemName,
      unitNo: loan.unitNo,
      amount: loan.returnedAt ? '借りた・返した' : '借りた',
      usage: null,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const days = [...new Set(rows.map((row) => dayHeading(row.at, snapshot.today)))];
  const added = snapshot.items.filter(
    (item) => selfName !== null && item.addReason !== 'stocktake' && item.addedBy === selfName,
  );
  return (
    <div className="inventory-records">
      {rows.length === 0 && <p className="inventory-empty">まだ記録はありません。</p>}
      {days.map((day) => (
        <section key={day} className="inventory-day">
          <h3 className="inventory-group-title">{day}</h3>
          <ul className="inv-list">
            {rows
              .filter((row) => dayHeading(row.at, snapshot.today) === day)
              .map((row) => {
                const cancelable =
                  row.usage &&
                  canCancelUsage({
                    usageMemberId: snapshot.memberId ?? '',
                    viewerId: snapshot.memberId,
                    usedOn: row.usage.practiceDate,
                    today: snapshot.today,
                    canceled: row.usage.canceledAt !== null,
                  });
                return (
                  <li key={row.key} className="inv-unit">
                    <span className="inv-unit-main">
                      <strong className={row.usage?.canceledAt ? 'is-canceled' : undefined}>
                        {row.name}
                        {row.unitNo !== null && (
                          <>
                            {' '}
                            <UnitNo no={row.unitNo} />
                          </>
                        )}
                      </strong>
                      <span className="inv-sub">
                        {timeText(row.at)}
                        {row.usage?.canceledAt ? '・取り消し済み' : ''}
                      </span>
                    </span>
                    <span className="inv-qty">{row.amount}</span>
                    {cancelable && row.usage && (
                      <button
                        type="button"
                        className="small secondary"
                        disabled={sending}
                        onClick={() => void act('inventory-use-cancel', { usageId: row.usage.id })}
                      >
                        取り消す
                      </button>
                    )}
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
      {added.length > 0 && (
        <section className="inventory-day">
          <h3 className="inventory-group-title">自分が足した備品</h3>
          <ul className="inv-list">
            {added.map((item) => {
              const place = visibleStocks(snapshot.stocks).find(
                (stock) => stock.itemId === item.id,
              )?.sectionId;
              return (
                <li key={item.id} className="inv-unit">
                  <span className="inv-unit-main">
                    <strong>{item.name}</strong>
                    <span className="inv-sub">
                      {shortDate(item.addedAt)}
                      {place ? `・${labels.get(place) ?? ''}` : ''}
                    </span>
                  </span>
                  <span className="inv-qty">{ADD_REASON_LABELS[item.addReason]}</span>
                </li>
              );
            })}
          </ul>
          <p className="inventory-hint">
            押すと在庫がその分へる。目安より少なくなれば買い出しリストへ。取り消せるのはその日のうちだけ。
          </p>
        </section>
      )}
    </div>
  );
}
