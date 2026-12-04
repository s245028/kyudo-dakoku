/** 副務と管理者の罰の操作。`run` は成功したら true */
export type PenaltyOperations = {
  sending: boolean;
  run: (action: string, params: object) => Promise<boolean>;
};

/** 罰を見ている人。管理者ログインは部員ではないので `memberId` が null */
export type PenaltyViewer = { memberId: string | null; admin: boolean };
