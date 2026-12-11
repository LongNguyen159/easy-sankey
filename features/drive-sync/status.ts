export interface DriveStatus {
  phase: string;
  message: string;
  busy: boolean;
  revision?: number;
  lastTransfer?: { direction: 'upload' | 'download'; at: string; directFallback?: boolean };
  email?: string;
  snapshots: { id: string; name: string; createdTime?: string }[];
}

export type DriveComparisonField =
  | { kind?: undefined; label: string; month?: string; local?: unknown; drive?: unknown; highlightWhole?: boolean }
  | { kind: 'month'; label: string; local?: string; drive?: string }
  | { kind: 'order'; label: string; local: DriveOrderItem[]; drive: DriveOrderItem[] };

type DriveOrderItem = { ID: string; Name: string };

export interface DriveComparison {
  showYear: boolean;
  groups: {
    name: string;
    rows: {
      key: string;
      name: string;
      month?: string;
      local: boolean;
      drive: boolean;
      difference?: { kind: 'added' | 'deleted'; side: 'local' | 'drive' };
      editedSides?: { local: boolean; drive: boolean };
      fields: DriveComparisonField[];
    }[];
  }[];
}
