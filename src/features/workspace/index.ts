export { workspaceFiles, workspaceFileKey, type WorkspaceFile } from './model/files';

export {getSharedFolders,createSharedFolder,updateSharedFolder,deleteSharedFolder,moveSharedMember,type SharedFolder} from './model/folders';
export {default as SharedFolderTree} from './ui/SharedFolderTree';
export { ensureSharedFolder, unifiedFolders, updateWorkspaceFolder, deleteWorkspaceFolder, moveWorkspaceMember, type WorkspaceFolder } from './model/unifiedFolders';
export { useWorkspaceRecentSearch, useWorkspaceTabs, useWorkspaceTabTitle, WORKSPACE_TERMINAL_PATH, type WorkspaceCreationKind, type WorkspaceTab } from './model/tabs';
export { WorkspaceTabsProvider } from './ui/WorkspaceTabsProvider';
export { default as WorkspaceTabBar } from './ui/WorkspaceTabBar';
export { default as WorkspaceActionMenu, type WorkspaceMenuAction } from './ui/WorkspaceActionMenu';
export { useWorkspaceResources, useWorkspaceBooks, type WorkspaceResourcesData, type WorkspaceResource } from './model/useWorkspaceResources';
export { default as WorkspaceResources } from './ui/WorkspaceResources';
