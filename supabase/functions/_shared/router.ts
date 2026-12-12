import type { RequestContext } from './context.ts';
import { AppError } from './errors.ts';
import {
  addException,
  deleteException,
  deleteExceptions,
  refreshAttendance,
  rejudge,
  setManualJudgement,
} from './actions/attendance.ts';
import { deleteRule, savePenaltyType, saveRule, updateSettings } from './actions/configuration.ts';
import { saveHits } from './actions/hits.ts';
import { deleteClubTachi, saveClubTachi, swapClubMembers } from './actions/club-tachi.ts';
import { compareSelectionMembers, deleteSelection, saveSelection } from './actions/selections.ts';
import { join, unjoin } from './actions/join.ts';
import { setKoma } from './actions/koma.ts';
import { cancelKomaChange, submitKomaChange } from './actions/koma-requests.ts';
import { deleteLineup, saveLineup } from './actions/lineups.ts';
import { cancelNotice, reviewNotice, submitNotice } from './actions/notices.ts';
import { approveMember, deleteMember, resetDevice, updateMember } from './actions/members.ts';
import {
  addPenalty,
  assignTask,
  cancelPenalty,
  completeTask,
  editTask,
} from './actions/penalties.ts';
import { pushConfig, pushSubscribe, pushUnsubscribe } from './actions/push.ts';
import { register } from './actions/register.ts';
import { scan, undoScan } from './actions/scan.ts';
import { setDojoSpot } from './actions/dojo.ts';
import {
  addItemStock,
  addPlace,
  addShelf,
  confirmStocktake,
  finishSection,
  importCsv,
  lockSection,
  mergeItems,
  releaseSection,
  renameLayout,
  setItem,
  setPlaceShelves,
  setSectionStock,
  startStocktake,
} from './actions/inventory.ts';
import { addBox, putInBox, removeBox, renameBox, takeFromBox } from './actions/inventory-box.ts';
import { deleteItem, saveFrequent, snoozeFrequent } from './actions/inventory-frequent.ts';
import {
  removeLayout,
  removeSectionStock,
  retrackSectionStock,
} from './actions/inventory-section.ts';
import {
  addShopping,
  cancelUsage,
  discard,
  loanUnit,
  markBought,
  markBrokenSeen,
  reportBroken,
  reportUsage,
  restoreDiscard,
  returnUnit,
} from './actions/inventory-use.ts';
import {
  addSchedule,
  announceSchedule,
  deleteSchedule,
  editEvent,
  editSchedule,
  saveEvent,
  saveTournamentDay,
} from './actions/schedule.ts';
import { setSquadAbsence } from './actions/squad.ts';
import { claimTransfer, createTransferCode } from './actions/transfer.ts';
import { changeGeneration, promoteGrades } from './actions/yearly.ts';
import type { Params } from './params.ts';

type Action = (context: RequestContext, params: Params) => Promise<object>;

/** アプリからの書き込みの一覧。名前はアプリ側の呼び出しと合わせる */
export const ACTIONS = {
  register,
  'create-transfer-code': createTransferCode,
  'claim-transfer': claimTransfer,
  'set-koma': setKoma,
  scan,
  'undo-scan': undoScan,
  join,
  unjoin,
  'submit-notice': submitNotice,
  'cancel-notice': cancelNotice,
  'submit-koma-change': submitKomaChange,
  'squad-absence': setSquadAbsence,
  'cancel-koma-change': cancelKomaChange,
  'push-config': pushConfig,
  'push-subscribe': pushSubscribe,
  'push-unsubscribe': pushUnsubscribe,
  'dojo-spot': setDojoSpot,
  // 備品：承認済みの部員全員
  'inventory-loan': loanUnit,
  'inventory-return': returnUnit,
  'inventory-use': reportUsage,
  'inventory-use-cancel': cancelUsage,
  'inventory-shopping-add': addShopping,
  'inventory-add-item': addItemStock,
  'inventory-broken': reportBroken,
  // 備品：棚卸（役職持ちと管理者）
  'inventory-lock': lockSection,
  'inventory-release': releaseSection,
  'inventory-done': finishSection,
  'inventory-box-add': addBox,
  'inventory-box-put': putInBox,
  'inventory-box-take': takeFromBox,
  'inventory-box-rename': renameBox,
  'inventory-box-remove': removeBox,
  'inventory-stock-set': setSectionStock,
  'inventory-stock-remove': removeSectionStock,
  'inventory-stock-retrack': retrackSectionStock,
  // 備品：副務と管理者
  'inventory-place-add': addPlace,
  'inventory-shelf-add': addShelf,
  'inventory-place-shelves': setPlaceShelves,
  'inventory-rename': renameLayout,
  'inventory-layout-remove': removeLayout,
  'inventory-item-set': setItem,
  'inventory-stocktake-start': startStocktake,
  'inventory-stocktake-confirm': confirmStocktake,
  'inventory-merge': mergeItems,
  'inventory-bought': markBought,
  'inventory-discard': discard,
  'inventory-restore': restoreDiscard,
  'inventory-frequent-save': saveFrequent,
  'inventory-frequent-snooze': snoozeFrequent,
  'inventory-item-delete': deleteItem,
  'inventory-broken-seen': markBrokenSeen,
  'inventory-import': importCsv,
  // 本人と、副務・管理者
  'save-hits': saveHits,
  'club-tachi-save': saveClubTachi,
  'club-tachi-delete': deleteClubTachi,
  'club-swap': swapClubMembers,
  'selection-save': saveSelection,
  'selection-delete': deleteSelection,
  'selection-compare': compareSelectionMembers,
  // 4役と管理者
  'schedule-add': addSchedule,
  'schedule-delete': deleteSchedule,
  'schedule-edit': editSchedule,
  'event-edit': editEvent,
  'schedule-announce': announceSchedule,
  'event-save': saveEvent,
  'tournament-day-save': saveTournamentDay,
  // 副務と管理者
  'add-penalty': addPenalty,
  'assign-task': assignTask,
  'edit-task': editTask,
  'complete-task': completeTask,
  'cancel-penalty': cancelPenalty,
  // 主将と副将（連絡の承認・出欠の判定・名簿・練習の時間）。連絡とコマを入れるのは主務も。
  // 設定・罰の種類・代替わり・役職の変更・部員の削除は主将と管理者だけ
  'admin-approve': approveMember,
  'admin-update-member': updateMember,
  'admin-reset-device': resetDevice,
  'admin-delete-member': deleteMember,
  'admin-add-exception': addException,
  'admin-delete-exception': deleteException,
  'admin-delete-exceptions': deleteExceptions,
  'admin-review-notice': reviewNotice,
  'admin-save-lineup': saveLineup,
  'admin-delete-lineup': deleteLineup,
  'admin-rejudge': rejudge,
  'admin-refresh-attendance': refreshAttendance,
  'admin-set-manual': setManualJudgement,
  'admin-update-settings': updateSettings,
  'admin-save-rule': saveRule,
  'admin-delete-rule': deleteRule,
  'admin-save-penalty-type': savePenaltyType,
  'change-generation': changeGeneration,
  'promote-grades': promoteGrades,
} satisfies Record<string, Action>;

export type ActionName = keyof typeof ACTIONS;

export type ActionResult = ({ ok: true } & object) | { ok: false; error: string };

export async function runAction(
  context: RequestContext,
  name: unknown,
  params: Params,
): Promise<ActionResult> {
  try {
    if (typeof name !== 'string' || !Object.hasOwn(ACTIONS, name)) {
      throw new AppError('不明な操作です');
    }
    return { ok: true, ...(await ACTIONS[name as ActionName](context, params)) };
  } catch (error) {
    if (error instanceof AppError) return { ok: false, error: error.message };
    throw error;
  }
}
