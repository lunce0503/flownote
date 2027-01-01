import { createContext, useContext, type ReactNode } from 'react';
import type { WorkspaceResourcesData } from '@/features/workspace';

export type { WorkspaceResourcesData, WorkspaceResource as WorkspaceResourceFile } from '@/features/workspace';

export const WorkspaceChromeContext = createContext<{
  headerActions: ReactNode;
  resourcesOpen: boolean;
  publishList: (resources: WorkspaceResourcesData | null) => void;
  favorites: ReadonlySet<string>;
  isCapabilityVisible: (id: string) => boolean;
} | null>(null);

export const useWorkspaceChrome = () => useContext(WorkspaceChromeContext);
