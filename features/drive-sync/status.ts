export interface DriveStatus {
  phase: string;
  message: string;
  busy: boolean;
  lastTransfer?: { direction: 'upload' | 'download'; at: string };
  email?: string;
  snapshots: { id: string; name: string; createdTime?: string }[];
}
