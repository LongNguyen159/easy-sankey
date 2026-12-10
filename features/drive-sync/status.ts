export interface DriveStatus {
  phase: string;
  message: string;
  busy: boolean;
  revision?: number;
  lastTransfer?: { direction: 'upload' | 'download'; at: string; directFallback?: boolean };
  email?: string;
  snapshots: { id: string; name: string; createdTime?: string }[];
}
