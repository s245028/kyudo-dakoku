export const TABS = {
  scan: {
    label: '打刻',
    icon: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M9 9h2v2H9zM13 13h2v2h-2zM13 9h2v2M9 13v2h2',
  },
  presence: {
    label: '在室',
    icon: 'M5.8 8a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0-6.4 0M3.5 19c.6-3 2.8-4.8 5.5-4.8s4.9 1.8 5.5 4.8M14.6 9a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0-4.8 0M15.5 14.4c2.3-.3 4.4 1.2 5 4.1',
  },
  hits: {
    label: '的中',
    icon: 'M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0M7.5 12a4.5 4.5 0 1 0 9 0a4.5 4.5 0 1 0-9 0M11 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0',
  },
  penalty: {
    label: '罰',
    icon: 'M6 3.5h12a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2zM8 8h8M8 12h8M8 16h5',
  },
  me: {
    label: '出欠',
    icon: 'M4.5 6.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2zM4.5 9.5h15M8.5 3v3M15.5 3v3M8 13.5h2M14 13.5h2M8 16.5h2',
  },
} as const;

export type TabId = keyof typeof TABS;
