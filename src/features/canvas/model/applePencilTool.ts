import type { WorkspaceDrawingTool } from './useCanvasState';

export const APPLE_PENCIL_DOUBLE_TAP_EVENT = 'flownote:apple-pencil-double-tap';

export const nextApplePencilTool = <Tool extends WorkspaceDrawingTool>(current: Tool, previous: Tool): { tool: Tool | "pen" | "eraser"; previous: Tool } => ({
  tool: current === 'eraser' ? (previous === 'eraser' ? 'pen' : previous) : 'eraser',
  previous: current,
});
