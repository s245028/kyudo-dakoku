import { lazy, Suspense } from 'react';
import type { OfficerTabProps } from './OfficerTab.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';

// 役職の画面は、開いたときにだけ読み込む
const OfficerTab = lazy(async () => {
  const { OfficerTab: component } = await import('./OfficerTab.tsx');
  return { default: component };
});

export function LazyOfficerTab(props: OfficerTabProps) {
  return (
    <Suspense fallback={<Skeleton />}>
      <OfficerTab {...props} />
    </Suspense>
  );
}
