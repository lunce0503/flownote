import '@/shared/styles/workspace.css';
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ChevronUp, Grid2X2, Loader2, Minus, Plus, Scan, Sparkles, X } from "lucide-react";
import { useTheme } from "@/features/theme";
import type { WorkspaceDrawingTool } from "@/features/canvas";
import Konva from "konva";
import { v4 as uuidv4 } from "uuid";
import { useCanvasState } from "@/features/canvas";
import { APPLE_PENCIL_DOUBLE_TAP_EVENT, nextApplePencilTool } from "@/features/canvas";
import { useDrawing } from "@/features/canvas";
import { useElementManipulation } from "@/features/canvas";
import { usePersistence } from "@/features/canvas";
import { useCanvasRendering } from "@/features/canvas";
import { useCanvasHistory } from "@/features/canvas";
import { useLineStreaming } from "@/features/canvas";
import {
    CANVAS_DOT_GRID_STORAGE_KEY,
    CANVAS_ERASER_IMAGES_STORAGE_KEY,
    CANVAS_ERASER_LINES_STORAGE_KEY,
    CANVAS_ERASER_TEXT_BOXES_STORAGE_KEY,
    CANVAS_PEN_COLOR_STORAGE_KEY,
    CANVAS_PENCIL_ONLY_MODE_STORAGE_KEY,
    DEFAULT_PEN_COLOR,
    DEFAULT_STROKE_WIDTH,
    DEFAULT_TEXT_BOX_HEIGHT,
    DEFAULT_TEXT_BOX_WIDTH,
    MAX_CANVAS_SCALE,
    MIN_CANVAS_SCALE,
    getLineBounds,
} from "@/features/canvas";
import { useStoredCanvasViewport } from "@/features/canvas";
import { isCanvasInteractiveTarget } from "@/features/canvas";
import { getCanvasTitle } from "@/features/canvas";
import {
    getLassoSelectionBounds,
    getLassoSelectionCount,
    type LassoSelection,
} from "@/features/canvas";
import { applyCanvasTextImport, getAutoTextBoxSize, getCanvasDroppedFiles, hasCanvasFileDrag, isCanvasRichTextBox, readCanvasTextFile, type CanvasTextImport } from "@/features/canvas";
import { isPdfFile, renderPdfPagesToImageFiles } from "@/features/canvas";
import type { CanvasDocumentSummary, Point, TextBoxElement } from "@/entities/canvas";
import { getCanvasDocuments, updateCanvasDocument } from "@/entities/canvas";
import { useLocalStorageBoolean } from "@/shared/lib/useLocalStorageBoolean";
import { deviceOwner, isDeviceModeTransitioning } from "@/shared/lib/deviceMode";
import { useDocumentTitle } from "@/shared/lib/useDocumentTitle";
import { useWorkspaceTabTitle } from '@/features/workspace';
import { subscribeSyncEvents } from "@/shared/lib/sync";
import { useCanvasPointerInput } from "../model/useCanvasPointerInput";
import { useLassoActions } from "../model/useLassoActions";
import { Toolbar } from "./Toolbar";
import { CanvasPlannerSuggestions } from "./CanvasPlannerSuggestions";
import { CanvasPdfReader } from "./CanvasPdfReader";
import { CanvasToolPointer } from "./CanvasToolPointer";
import { CanvasRichText } from "./CanvasRichText";
import { CanvasTextBoxEditor } from "./CanvasTextBoxEditor";
import "./canvas-rich-text.css";
import "../index.css";

const isEditableKeyboardTarget = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) return false;
    const tagName = target.tagName.toLowerCase();
    return tagName === "input" || tagName === "textarea" || tagName === "select" || target.isContentEditable;
};

const isClipboardImageFile = (file: File | null | undefined) => (
    Boolean(file && (file.type.startsWith("image/") || /\.(avif|bmp|gif|jpe?g|png|webp)$/i.test(file.name)))
);

const getClipboardImageFile = (clipboardData: DataTransfer | null) => {
    if (!clipboardData) return null;

    const fileFromFiles = Array.from(clipboardData.files).find(isClipboardImageFile);
    if (fileFromFiles) return fileFromFiles;

    for (const item of Array.from(clipboardData.items)) {
        if (item.kind !== "file" && !item.type.startsWith("image/")) continue;
        const file = item.getAsFile();
        if (!isClipboardImageFile(file) && !item.type.startsWith("image/")) continue;
        return file;
    }

    return null;
};

type AssetImportState = {
    status: "idle" | "importing" | "complete" | "failed";
    message: string;
};

const Canvas = () => {
    const canvasRootRef = useRef<HTMLDivElement | null>(null);
    const canvasViewportRef = useRef<HTMLDivElement | null>(null);
    const konvaRendererRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const { theme } = useTheme();
    const [viewport, setViewport] = useState(() => ({
        width: window.innerWidth,
        height: Math.max(window.innerHeight - 56, 320),
    }));

    const [canvasDocuments, setCanvasDocuments] = useState<CanvasDocumentSummary[]>([]);
    const { canvasId: routeCanvasId } = useParams<{ canvasId: string }>();
    const navigate = useNavigate();
    const selectedCanvasId = routeCanvasId ?? null;

    const { offset, setOffset, scale, setScale, tool, setTool, getCanvasCoords } = useCanvasState<WorkspaceDrawingTool>(canvasRef);
    const previousPencilToolRef = useRef<typeof tool>('pen');

    useEffect(() => {
        const handlePencilDoubleTap = () => {
            setTool((current) => {
                const next = nextApplePencilTool(current, previousPencilToolRef.current);
                previousPencilToolRef.current = next.previous;
                return next.tool;
            });
        };
        window.addEventListener(APPLE_PENCIL_DOUBLE_TAP_EVENT, handlePencilDoubleTap);
        return () => window.removeEventListener(APPLE_PENCIL_DOUBLE_TAP_EVENT, handlePencilDoubleTap);
    }, [setTool]);

    const {
        isDrawing,
        setIsDrawing,
        drawnLines,
        setDrawnLines,
        currentLineRef,
        appendPointerToCurrentLine,
        finishCurrentLine,
        eraseAtPointer,
    } = useDrawing(getCanvasCoords);
    const {
        images,
        setImages,
        textBoxes,
        setTextBoxes,
        movingObject,
        setMovingObject,
        eraseElementAtPointer,
        moveElement,
    } = useElementManipulation(getCanvasCoords);
    const { canUndo, canRedo, clearHistory, recordHistory, redo, undo } = useCanvasHistory({
        lines: drawnLines,
        images,
        textBoxes,
        setDrawnLines,
        setImages,
        setTextBoxes,
    });
    const {
        remoteLines: remoteStreamingLines,
        streamCallbacks,
        beginLocalLine,
        streamLocalPoints,
        finishLocalLine,
        resetLocalLine,
        clearRemoteLines,
    } = useLineStreaming(clearHistory);
    const {
        handleSave,
        recoverConflictCopy,
        requestSave,
        handleLoad,
        cancelCanvasLoad,
        addImageFile,
        handleFlushSave,
        retryPendingSaves,
        cancelPendingSaves,
        saveState,
        streamLineStart,
        streamLinePoints,
        streamLineEnd,
    } = usePersistence(
        drawnLines,
        images,
        textBoxes,
        setDrawnLines,
        setImages,
        setTextBoxes,
        selectedCanvasId,
        streamCallbacks,
    );
    const handleFlushSaveRef = useRef(handleFlushSave);
    const selectedCanvasIdRef = useRef(selectedCanvasId);
    const [lassoSelection, setLassoSelection] = useState<LassoSelection | null>(null);
    const [pencilOnlyMode, setPencilOnlyMode] = useLocalStorageBoolean(CANVAS_PENCIL_ONLY_MODE_STORAGE_KEY, true);
    const [penColor, setPenColor] = useState(() => localStorage.getItem(CANVAS_PEN_COLOR_STORAGE_KEY) || DEFAULT_PEN_COLOR);
    const [strokeWidth, setStrokeWidth] = useState(DEFAULT_STROKE_WIDTH);
    const [editingTextBoxId, setEditingTextBoxId] = useState<string | null>(null);
    const [editingTextValue, setEditingTextValue] = useState("");
    const [fileDropTarget, setFileDropTarget] = useState<string | null | undefined>(undefined);
    const editingTextBoxSnapshotRef = useRef<TextBoxElement | null>(null);
    const skipTextBlurCommitRef = useRef(false);
    const [showDotGrid, setShowDotGrid] = useLocalStorageBoolean(CANVAS_DOT_GRID_STORAGE_KEY, true);
    const [isCanvasSettingsVisible, setIsCanvasSettingsVisible] = useState(false);
    const [isPlannerSuggestionsVisible, setIsPlannerSuggestionsVisible] = useState(false);
    const [isPdfReaderVisible, setIsPdfReaderVisible] = useState(false);
    const pdfTriggerRef = useRef<HTMLButtonElement>(null);
    const codexDialogRef = useRef<HTMLDialogElement>(null);
    const [assetImportState, setAssetImportState] = useState<AssetImportState>({
        status: "idle",
        message: "이미지 또는 PDF 추가",
    });
    const [canEraseLines, setCanEraseLines] = useLocalStorageBoolean(CANVAS_ERASER_LINES_STORAGE_KEY, true);
    const [canEraseImages, setCanEraseImages] = useLocalStorageBoolean(CANVAS_ERASER_IMAGES_STORAGE_KEY, true);
    const [canEraseTextBoxes, setCanEraseTextBoxes] = useLocalStorageBoolean(CANVAS_ERASER_TEXT_BOXES_STORAGE_KEY, true);

    const currentLineStyle = useMemo(() => {
        if (tool !== "highlighter") return { color: penColor, strokeWidth };
        const { r, g, b } = Konva.Util.getRGB(penColor === DEFAULT_PEN_COLOR ? "#c99008" : penColor);
        return { color: `rgba(${r},${g},${b},0.42)`, strokeWidth: Math.max(12, strokeWidth * 3) };
    }, [penColor, strokeWidth, tool]);
    const eraserTargets = useMemo(() => ({
        lines: canEraseLines,
        images: canEraseImages,
        textBoxes: canEraseTextBoxes,
    }), [canEraseImages, canEraseLines, canEraseTextBoxes]);
    const renderLines = useMemo(
        () => [...drawnLines, ...remoteStreamingLines],
        [drawnLines, remoteStreamingLines],
    );
    const { redrawWith, redrawActiveStroke } = useCanvasRendering(konvaRendererRef, offset, scale, currentLineRef, currentLineStyle, viewport, theme === "dark");
    const { offsetRef, scaleRef } = useStoredCanvasViewport({
        selectedCanvasId,
        offset,
        scale,
        setOffset,
        setScale,
    });

    const editingTextBox = useMemo(
        () => textBoxes.find((textBox) => textBox.id === editingTextBoxId && textBox.status !== "deleted") ?? null,
        [editingTextBoxId, textBoxes],
    );

    const richTextBoxes = useMemo(() => textBoxes
        .filter(isCanvasRichTextBox)
        .filter(box => box.status !== "deleted" && box.id !== editingTextBoxId)
        .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0)), [editingTextBoxId, textBoxes]);

    const loadCanvasDocuments = useCallback(async () => {
        try {
            setCanvasDocuments(await getCanvasDocuments());
        } catch (error) {
            console.error("Failed to load canvas documents:", error);
        }
    }, []);

    useEffect(() => {
        const visibleTextBoxes = editingTextBoxId
            ? textBoxes.filter((textBox) => textBox.id !== editingTextBoxId)
            : textBoxes;
        redrawWith(renderLines, images, visibleTextBoxes);
    }, [editingTextBoxId, images, redrawWith, renderLines, textBoxes, theme]);

    useEffect(() => {
        selectedCanvasIdRef.current = selectedCanvasId;
    }, [selectedCanvasId]);

    useEffect(() => {
        handleFlushSaveRef.current = handleFlushSave;
    }, [handleFlushSave]);

    useEffect(() => {
        const root = canvasRootRef.current;
        if (!root) return;

        const preventCanvasCallout = (event: Event) => {
            if (isCanvasInteractiveTarget(event.target)) return;
            event.preventDefault();
        };

        root.addEventListener("contextmenu", preventCanvasCallout);
        root.addEventListener("selectstart", preventCanvasCallout);
        root.addEventListener("dragstart", preventCanvasCallout);
        root.addEventListener("touchstart", preventCanvasCallout, { passive: false });
        root.addEventListener("touchmove", preventCanvasCallout, { passive: false });

        return () => {
            root.removeEventListener("contextmenu", preventCanvasCallout);
            root.removeEventListener("selectstart", preventCanvasCallout);
            root.removeEventListener("dragstart", preventCanvasCallout);
            root.removeEventListener("touchstart", preventCanvasCallout);
            root.removeEventListener("touchmove", preventCanvasCallout);
        };
    }, []);

    useEffect(() => {
        const timer = window.setTimeout(() => void loadCanvasDocuments(), 0);
        return () => window.clearTimeout(timer);
    }, [loadCanvasDocuments]);

    useEffect(() => {
        if (!selectedCanvasId) return undefined;
        let active = true;
        const loadSelection = async () => {
            await Promise.resolve();
            if (!active) return;
            setEditingTextBoxId(null);
            setEditingTextValue("");
            clearRemoteLines();
            await handleLoad("selection");
            if (active) clearHistory();
        };
        void loadSelection();
        return () => { active = false; };
    }, [clearHistory, clearRemoteLines, handleLoad, selectedCanvasId]);

    useEffect(() => subscribeSyncEvents((event) => {
        if (event.resource === "canvas" || event.resource === "all") {
            void loadCanvasDocuments();
        }
    }), [loadCanvasDocuments]);

    useEffect(() => {
        if (selectedCanvasId) requestSave();
    }, [drawnLines, images, textBoxes, requestSave, selectedCanvasId]);

    useEffect(() => {
        const flushCanvasSave = () => {
            if (selectedCanvasIdRef.current) handleFlushSaveRef.current();
        };

        const handleVisibilityChange = () => {
            if (document.visibilityState === "hidden") {
                flushCanvasSave();
            }
        };

        document.addEventListener("visibilitychange", handleVisibilityChange);
        window.addEventListener("pagehide", flushCanvasSave);
        window.addEventListener("beforeunload", flushCanvasSave);

        return () => {
            document.removeEventListener("visibilitychange", handleVisibilityChange);
            window.removeEventListener("pagehide", flushCanvasSave);
            window.removeEventListener("beforeunload", flushCanvasSave);
            flushCanvasSave();
        };
    }, []);

    useEffect(() => {
        const element = canvasViewportRef.current;
        if (!element) return;

        const updateViewportSize = () => {
            const rect = element.getBoundingClientRect();
            setViewport({
                width: Math.max(Math.round(rect.width), 1),
                height: Math.max(Math.floor(rect.height), 1),
            });
        };

        updateViewportSize();

        const resizeObserver = new ResizeObserver(updateViewportSize);
        resizeObserver.observe(element);
        window.addEventListener("resize", updateViewportSize);

        return () => {
            resizeObserver.disconnect();
            window.removeEventListener("resize", updateViewportSize);
        };
    }, []);

    const lassoSelectionCount = getLassoSelectionCount(lassoSelection);

    const viewportCenter = useMemo(() => ({
        x: (viewport.width / 2 - offset.x) / scale,
        y: (viewport.height / 2 - offset.y) / scale,
    }), [offset.x, offset.y, scale, viewport.height, viewport.width]);

    const getDisplayedViewportCenter = useCallback(() => {
        const canvas = canvasRef.current;
        if (!canvas) return viewportCenter;

        const rect = canvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return viewportCenter;

        const scaleX = canvas.width / rect.width;
        const scaleY = canvas.height / rect.height;
        return {
            x: ((rect.width / 2) * scaleX - offsetRef.current.x) / scaleRef.current,
            y: ((rect.height / 2) * scaleY - offsetRef.current.y) / scaleRef.current,
        };
    }, [offsetRef, scaleRef, viewportCenter]);

    const selectedCanvasTitle = useMemo(() => (
        getCanvasTitle(canvasDocuments, selectedCanvasId)
    ), [canvasDocuments, selectedCanvasId]);
    useDocumentTitle("캔버스", selectedCanvasTitle || selectedCanvasId || "캔버스");
    useWorkspaceTabTitle(selectedCanvasTitle);

    const handleRenameCanvas = useCallback(async (title: string) => {
        if (!selectedCanvasId) throw new Error("선택된 캔버스가 없습니다.");
        const owner = deviceOwner();
        const path = window.location.pathname;
        const current = () => selectedCanvasIdRef.current === selectedCanvasId
            && window.location.pathname === path && deviceOwner() === owner && !isDeviceModeTransitioning();
        if (!owner || !current()) throw new Error("계정과 캔버스를 다시 확인해 주세요.");
        const updated = await updateCanvasDocument(selectedCanvasId, title).catch(async error => {
            // A dropped response can follow a successful write. Confirm without replaying the mutation.
            if (!current()) throw error;
            const documents = await getCanvasDocuments();
            const saved = documents.find(document => document.id === selectedCanvasId && document.title === title);
            if (!saved || !current()) throw error;
            return saved;
        });
        if (!current() || updated.id !== selectedCanvasId) return;
        setCanvasDocuments((current) => current.some((document) => document.id === updated.id)
            ? current.map((document) => document.id === updated.id ? updated : document)
            : [updated, ...current]);
    }, [selectedCanvasId]);

    const handleAssetUpload = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
        const selectedFiles = Array.from(event.target.files ?? []);
        event.target.value = "";
        if (selectedFiles.length === 0) return;

        recordHistory();
        setAssetImportState({ status: "importing", message: "파일을 캔버스로 가져오는 중" });
        const placementCenter = getDisplayedViewportCenter();
        let placementIndex = 0;
        let importedCount = 0;
        let failedCount = 0;

        for (const file of selectedFiles) {
            try {
                setAssetImportState({
                    status: "importing",
                    message: isPdfFile(file) ? `${file.name} 페이지를 변환하는 중` : `${file.name} 가져오는 중`,
                });
                const imageFiles = isPdfFile(file) ? await renderPdfPagesToImageFiles(file) : [file];
                for (const imageFile of imageFiles) {
                    const added = await addImageFile(imageFile, {
                        x: placementCenter.x,
                        y: placementCenter.y + placementIndex * 840,
                    });
                    placementIndex += 1;
                    if (added) importedCount += 1;
                    else failedCount += 1;
                }
            } catch (importError) {
                console.error("Failed to import a canvas asset:", importError);
                failedCount += 1;
            }
        }

        if (importedCount > 0) {
            setTool("lasso");
            setAssetImportState({
                status: failedCount > 0 ? "failed" : "complete",
                message: failedCount > 0
                    ? `${importedCount}개를 가져왔고 ${failedCount}개는 실패했습니다.`
                    : `${importedCount}개를 가져왔습니다. 올가미로 이동하거나 크기를 바꿀 수 있습니다.`,
            });
        } else {
            setAssetImportState({ status: "failed", message: "파일을 가져오지 못했습니다." });
        }
    }, [addImageFile, getDisplayedViewportCenter, recordHistory, setTool]);

    useEffect(() => {
        if (assetImportState.status !== "complete") return;
        const timer = window.setTimeout(() => setAssetImportState({
            status: "idle",
            message: "이미지 또는 PDF 추가",
        }), 5_000);
        return () => window.clearTimeout(timer);
    }, [assetImportState.status]);

    const lassoBounds = useMemo(() => (
        getLassoSelectionBounds(lassoSelection, drawnLines, images, textBoxes)
    ), [drawnLines, images, lassoSelection, textBoxes]);

    const togglePencilOnlyMode = () => setPencilOnlyMode((current) => !current);


    const handlePenColorChange = (color: string) => {
        setPenColor(color);
        localStorage.setItem(CANVAS_PEN_COLOR_STORAGE_KEY, color);
        if (tool !== "highlighter" && tool !== "rectangle") setTool("pen");
    };

    const togglePenEraserTool = () => {
        setTool(tool === "eraser" ? "pen" : "eraser");
    };

    const beginTextBoxEdit = (textBox: TextBoxElement) => {
        editingTextBoxSnapshotRef.current = { ...textBox };
        skipTextBlurCommitRef.current = false;
        setEditingTextBoxId(textBox.id);
        setEditingTextValue(textBox.text);
    };

    const updateEditingTextValue = (value: string) => {
        setEditingTextValue(value);
        if (!editingTextBoxId) return;

        setTextBoxes((prev) => prev.map((textBox) => {
            if (textBox.id !== editingTextBoxId) return textBox;
            const nextSize = isCanvasRichTextBox(textBox) ? textBox : getAutoTextBoxSize(value, textBox);
            return {
                ...textBox,
                text: value,
                width: nextSize.width,
                height: nextSize.height,
                status: textBox.status === "new" ? "new" as const : "modified" as const,
            };
        }));
    };

    const commitTextBoxEdit = (imported?: CanvasTextImport) => {
        if (!editingTextBoxId) return;
        const nextText = imported?.text ?? editingTextValue.trimEnd();
        setTextBoxes((prev) => prev.flatMap((textBox) => {
            if (textBox.id !== editingTextBoxId) return [textBox];
            if (imported) return [applyCanvasTextImport(textBox, imported)];
            const nextSize = isCanvasRichTextBox(textBox) ? textBox : getAutoTextBoxSize(nextText, textBox);
            if (!nextText.trim()) return textBox.status === "new" ? [] : [{ ...textBox, text: "", status: "deleted" as const }];
            return [{
                ...textBox,
                text: nextText,
                width: nextSize.width,
                height: nextSize.height,
                status: textBox.status === "new" ? "new" as const : "modified" as const,
            }];
        }));
        setEditingTextBoxId(null);
        setEditingTextValue("");
        editingTextBoxSnapshotRef.current = null;
    };

    const cancelTextBoxEdit = () => {
        if (!editingTextBoxId) return;
        const original = editingTextBoxSnapshotRef.current;
        skipTextBlurCommitRef.current = true;
        setTextBoxes((prev) => original
            ? prev.map((textBox) => (textBox.id === editingTextBoxId ? original : textBox))
            : prev.filter((textBox) => textBox.id !== editingTextBoxId));
        setEditingTextBoxId(null);
        setEditingTextValue("");
        editingTextBoxSnapshotRef.current = null;
    };

    const createTextBoxAt = (point: Point) => {
        const id = uuidv4();
        setTextBoxes((prev) => [...prev, {
            id,
            text: "",
            x: point.x,
            y: point.y,
            width: DEFAULT_TEXT_BOX_WIDTH,
            height: DEFAULT_TEXT_BOX_HEIGHT,
            color: penColor,
            status: "new",
        }]);
        editingTextBoxSnapshotRef.current = null;
        skipTextBlurCommitRef.current = false;
        setEditingTextBoxId(id);
        setEditingTextValue("");
    };

    const textBoxAtPoint = ({ x, y }: Point) => {
        let topBox: TextBoxElement | undefined;
        for (const box of textBoxes) {
            if (box.status === "deleted" || box.id === editingTextBoxId || x < box.x || x > box.x + box.width || y < box.y || y > box.y + box.height) continue;
            const rich = isCanvasRichTextBox(box);
            const topIsRich = topBox ? isCanvasRichTextBox(topBox) : false;
            if (!topBox || (rich && !topIsRich)
                || (rich === topIsRich && (box.zIndex ?? 0) >= (topBox.zIndex ?? 0))) {
                topBox = box;
            }
        }
        return topBox;
    };

    const handleTextBoxFileDrag = (event: React.DragEvent<HTMLDivElement>) => {
        if (!hasCanvasFileDrag(event.dataTransfer)) return;
        event.preventDefault();
        if (saveState.status === "loading") {
            event.dataTransfer.dropEffect = "none";
            return;
        }
        event.dataTransfer.dropEffect = "copy";
        const overEditor = event.target instanceof Element && event.target.closest('[data-testid="canvas-text-box-editor"]');
        setFileDropTarget(overEditor ? editingTextBoxId : textBoxAtPoint(getCanvasCoords(event.nativeEvent))?.id ?? null);
    };

    const handleTextBoxFileDrop = async (event: React.DragEvent<HTMLDivElement>) => {
        if (!hasCanvasFileDrag(event.dataTransfer)) return;
        event.preventDefault();
        if (saveState.status === "loading") return;
        const point = getCanvasCoords(event.nativeEvent);
        const box = textBoxAtPoint(point);
        const files = getCanvasDroppedFiles(event.dataTransfer);
        const surface = event.currentTarget;
        try {
            if (files.length !== 1) throw new Error("텍스트 상자 하나에는 파일 한 개를 넣을 수 있습니다.");
            const content = await readCanvasTextFile(files[0]);
            if (!surface.isConnected) return;
            recordHistory();
            if (box) {
                setTextBoxes(current => current.map(item => item.id === box.id && item.status !== "deleted"
                    && item.text === box.text && item.format === box.format ? applyCanvasTextImport(item, content) : item));
            } else {
                const imported = applyCanvasTextImport({
                    id: uuidv4(), text: "", x: point.x, y: point.y,
                    width: DEFAULT_TEXT_BOX_WIDTH, height: DEFAULT_TEXT_BOX_HEIGHT, color: penColor, status: "new",
                }, content);
                // Start near the pointer and fit the new card where the viewport allows.
                const inset = 8 / scale;
                const visibleLeft = -offset.x / scale + inset;
                const visibleTop = -offset.y / scale + inset;
                imported.x = Math.max(visibleLeft, Math.min(imported.x, visibleLeft + viewport.width / scale - imported.width - 2 * inset));
                imported.y = Math.max(visibleTop, Math.min(imported.y, visibleTop + viewport.height / scale - imported.height - 2 * inset));
                setTextBoxes(current => [...current, imported]);
            }
            setAssetImportState({ status: "complete", message: "파일을 텍스트 상자에 넣었습니다." });
        } catch (error) {
            if (surface.isConnected) setAssetImportState({
                status: "failed",
                message: error instanceof Error ? error.message : "파일을 가져오지 못했습니다.",
            });
        }
    };

    const {
        lassoClipboard,
        moveLassoSelection,
        handleScaleLassoSelection,
        handleCopyLassoSelection,
        handlePasteLassoSelection,
        handleChangeLassoSelectionColor,
        handleDeleteLassoSelection,
        handleBringLassoSelectionToFront,
        handleSendLassoSelectionToBack,
    } = useLassoActions({
        lassoSelection,
        setLassoSelection,
        lassoBounds,
        drawnLines,
        images,
        textBoxes,
        setDrawnLines,
        setImages,
        setTextBoxes,
        setTool,
        recordHistory,
    });

    const {
        handlePointerDown,
        handlePointerMove,
        handlePointerUp,
        handleLostPointerCapture,
        handleWheel,
        isMiddleDragging,
    } = useCanvasPointerInput({
        canvasId: selectedCanvasId,
        tool,
        pencilOnlyMode,
        penColor: currentLineStyle.color,
        offsetRef,
        scaleRef,
        setOffset,
        setScale,
        getCanvasCoords,
        isDrawing,
        setIsDrawing,
        currentLineRef,
        appendPointerToCurrentLine,
        finishCurrentLine,
        eraseAtPointer,
        drawnLines,
        setDrawnLines,
        images,
        textBoxes,
        movingObject,
        setMovingObject,
        eraseElementAtPointer,
        moveElement,
        eraserTargets,
        editingTextBoxId,
        commitTextBoxEdit,
        beginTextBoxEdit,
        createTextBoxAt,
        lassoSelection,
        setLassoSelection,
        lassoBounds,
        moveLassoSelection,
        recordHistory,
        redrawActiveStroke,
        togglePenEraserTool,
        beginLocalLine,
        streamLocalPoints,
        finishLocalLine,
        resetLocalLine,
        streamLineStart,
        streamLinePoints,
        streamLineEnd,
        createLineId: uuidv4,
        strokeWidth: currentLineStyle.strokeWidth,
    });

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (isEditableKeyboardTarget(event.target) || codexDialogRef.current?.open) return;

            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
                event.preventDefault();
                if (event.shiftKey) redo();
                else undo();
                return;
            }
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "y") {
                event.preventDefault();
                redo();
                return;
            }
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c") {
                if (lassoSelectionCount > 0) {
                    event.preventDefault();
                    handleCopyLassoSelection();
                }
                return;
            }
            if (event.key === "e") setTool("eraser");
            else if (event.key === "p") setTool("pen");
            else if (event.key === "h") setTool("handle");
            else if (event.key === "t") setTool("text");
            else if (event.key === "l") setTool("lasso");
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [handleCopyLassoSelection, lassoSelectionCount, redo, setTool, undo]);

    useEffect(() => {
        const handlePaste = (event: ClipboardEvent) => {
            if (isEditableKeyboardTarget(event.target)) return;

            const imageFile = getClipboardImageFile(event.clipboardData);
            if (!imageFile) {
                if (lassoClipboard) {
                    event.preventDefault();
                    handlePasteLassoSelection();
                }
                return;
            }

            event.preventDefault();
            recordHistory();
            void addImageFile(imageFile, getDisplayedViewportCenter());
        };

        window.addEventListener("paste", handlePaste);
        return () => window.removeEventListener("paste", handlePaste);
    }, [addImageFile, getDisplayedViewportCenter, handlePasteLassoSelection, lassoClipboard, recordHistory]);

    const updateZoom = (target: number) => {
        const next = Math.min(MAX_CANVAS_SCALE, Math.max(MIN_CANVAS_SCALE, target));
        const center = getDisplayedViewportCenter();
        setScale(next);
        setOffset({ x: viewport.width / 2 - center.x * next, y: viewport.height / 2 - center.y * next });
    };
    const fitCanvas = () => {
        let left = Infinity;
        let top = Infinity;
        let right = -Infinity;
        let bottom = -Infinity;
        const include = (minX: number, minY: number, maxX: number, maxY: number) => {
            left = Math.min(left, minX);
            top = Math.min(top, minY);
            right = Math.max(right, maxX);
            bottom = Math.max(bottom, maxY);
        };
        for (const line of drawnLines) {
            if (line.status === "deleted" || !line.points.length) continue;
            const bounds = getLineBounds(line);
            include(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY);
        }
        for (const item of [...images, ...textBoxes]) {
            if (item.status !== "deleted") include(item.x, item.y, item.x + item.width, item.y + item.height);
        }
        if (!Number.isFinite(left)) {
            setScale(1);
            setOffset({ x: 0, y: 0 });
            return;
        }
        const fitWidth = Math.max(1, viewport.width - 48);
        const fitHeight = Math.max(1, viewport.height - 132);
        const next = Math.max(MIN_CANVAS_SCALE, Math.min(1, fitWidth / Math.max(1, right - left), fitHeight / Math.max(1, bottom - top)));
        setScale(next);
        setOffset({ x: viewport.width / 2 - (left + right) / 2 * next, y: viewport.height / 2 - (top + bottom) / 2 * next });
    };
    const closePdfReader = useCallback(() => {
        setIsPdfReaderVisible(false);
        pdfTriggerRef.current?.focus();
    }, []);

    useEffect(() => {
        if (!isPdfReaderVisible && !isCanvasSettingsVisible) return;
        const escape = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented || codexDialogRef.current?.open || editingTextBoxId) return;
            if (isCanvasSettingsVisible) setIsCanvasSettingsVisible(false);
            else if (isPdfReaderVisible) closePdfReader();
        };
        window.addEventListener('keydown', escape);
        return () => window.removeEventListener('keydown', escape);
    }, [closePdfReader, editingTextBoxId, isCanvasSettingsVisible, isPdfReaderVisible]);

    const handleContextMenu = (event: React.MouseEvent) => event.preventDefault();
    const dotSpacing = 24 * scale;
    const zoomPercent = Math.round(scale * 100);
    const editorWidth = Math.min(viewport.width, Math.max(180, editingTextBox?.format ? 320 : 0, (editingTextBox?.width ?? 0) * scale));
    const editorHeight = Math.min(Math.max(100, viewport.height * 0.75), Math.max(100, editingTextBox?.format ? 220 : 0, (editingTextBox?.height ?? 0) * scale + 38), viewport.height);

    return (
        <div
            ref={canvasRootRef}
            className="canvas-touch-root workspace-surface canvas-editor-root"
            onContextMenu={handleContextMenu}
            style={{ userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none", touchAction: isPdfReaderVisible ? "auto" : "none" }}
        >
            <div className="canvas-reading-layout">
            <div ref={canvasViewportRef} className="canvas-artboard relative min-h-0 min-w-0 flex-1 overflow-clip"
                onDragEnter={handleTextBoxFileDrag}
                onDragOver={handleTextBoxFileDrag}
                onDragLeave={event => {
                    if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
                        setFileDropTarget(undefined);
                    }
                }}
                onDropCapture={() => setFileDropTarget(undefined)}
                onDrop={event => { void handleTextBoxFileDrop(event); }}>
                {/* 툴바는 폴더 패널과 같이 캔버스 위에 떠 있는 오버레이다(문서 흐름에서 제외 → 캔버스 전체 높이 사용). */}
                <Toolbar
                    key={selectedCanvasId}
                    canvasTitle={selectedCanvasTitle}
                    onNavigateToWorkspace={() => navigate("/canvas")}
                    onRenameCanvas={handleRenameCanvas}
                    tool={tool}
                    setTool={setTool}
                    handleAssetUpload={handleAssetUpload}
                    isImportingAssets={assetImportState.status === "importing"}
                    assetImportMessage={assetImportState.message}
                    handleSave={handleSave}
                    onRecoverConflict={async () => { const id = await recoverConflictCopy(); if (id) navigate(`/canvas/${id}`); }}
                    handleLoad={handleLoad}
                    cancelCanvasLoad={cancelCanvasLoad}
                    retryPendingSaves={retryPendingSaves}
                    cancelPendingSaves={cancelPendingSaves}
                    saveState={saveState}
                    handleUndo={undo}
                    canUndo={canUndo}
                    canRedo={canRedo}
                    handleRedo={redo}
                    strokeWidth={strokeWidth}
                    onStrokeWidthChange={setStrokeWidth}
                    lassoSelectionCount={lassoSelectionCount}
                    hasCopiedLassoSelection={Boolean(lassoClipboard)}
                    onCopyLassoSelection={handleCopyLassoSelection}
                    onPasteLassoSelection={handlePasteLassoSelection}
                    onDeleteLassoSelection={handleDeleteLassoSelection}
                    onScaleLassoSelection={handleScaleLassoSelection}
                    onChangeLassoSelectionColor={handleChangeLassoSelectionColor}
                    onBringLassoSelectionToFront={handleBringLassoSelectionToFront}
                    onSendLassoSelectionToBack={handleSendLassoSelectionToBack}
                    onClearLassoSelection={() => setLassoSelection(null)}
                    penColor={penColor}
                    onPenColorChange={handlePenColorChange}
                    isCanvasSettingsVisible={isCanvasSettingsVisible}
                    onToggleCanvasSettingsVisible={() => setIsCanvasSettingsVisible((current) => !current)}
                    onOpenPlannerSuggestions={() => { setIsCanvasSettingsVisible(false); setIsPlannerSuggestionsVisible(true); }}
                    isPdfReaderVisible={isPdfReaderVisible}
                    onTogglePdfReader={trigger => {
                        pdfTriggerRef.current = trigger;
                        if (isPdfReaderVisible) closePdfReader();
                        else {
                            setIsCanvasSettingsVisible(false);
                            setIsPlannerSuggestionsVisible(false);
                            setIsPdfReaderVisible(true);
                        }
                    }}
                />
                {isPlannerSuggestionsVisible && <CanvasPlannerSuggestions key={selectedCanvasId} canvasTitle={selectedCanvasTitle} textBoxes={textBoxes} onClose={() => setIsPlannerSuggestionsVisible(false)} />}
                {assetImportState.status !== "idle" && (
                    <div
                        data-canvas-touch-allow="true"
                        className={`absolute bottom-18 right-3 z-50 max-w-[min(24rem,calc(100%-1.5rem))] rounded-md px-3 py-2 text-sm font-semibold shadow-lg ring-1 ${assetImportState.status === "failed" ? "bg-red-50 text-red-800 ring-red-200" : "bg-white text-stone-800 ring-stone-200"}`}
                        role="status"
                        aria-live="polite"
                    >
                        <span className="inline-flex items-center gap-2">
                            {assetImportState.status === "importing" && <Loader2 size={16} className="animate-spin" />}
                            {assetImportState.message}
                        </span>
                    </div>
                )}
                {isCanvasSettingsVisible && (
                    <div
                        data-canvas-touch-allow="true"
                        className="canvas-settings absolute right-4 top-20 z-40 max-h-[calc(100%-6rem)] w-72 max-w-[calc(100%-2rem)] overflow-y-auto rounded-lg p-3 shadow-xl"
                    >
                        <div className="mb-3 flex items-center justify-between">
                            <div>
                                <h2 className="text-base font-semibold">캔버스 설정</h2>
                            </div>
                            <button type="button" className="inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-stone-100" onClick={() => setIsCanvasSettingsVisible(false)} title="설정 닫기">
                                <X size={16} />
                            </button>
                        </div>

                        <div className="grid gap-2 text-sm">
                            <label className="flex items-center justify-between gap-3 rounded-md canvas-settings-section px-3 py-2">
                                <span className="font-semibold">점 격자 표시</span>
                                <input type="checkbox" checked={showDotGrid} onChange={(event) => setShowDotGrid(event.currentTarget.checked)} />
                            </label>
                            <label className="flex items-center justify-between gap-3 rounded-md canvas-settings-section px-3 py-2">
                                <span className="font-semibold">펜슬 전용 그리기</span>
                                <input type="checkbox" checked={pencilOnlyMode} onChange={togglePencilOnlyMode} />
                            </label>
                            <div className="rounded-md canvas-settings-section p-3">
                                <p className="mb-2 text-xs font-semibold">지우개 대상</p>
                                <div className="grid gap-2">
                                    <label className="flex min-h-9 items-center justify-between gap-3">
                                        <span className="text-sm font-semibold">선</span>
                                        <input type="checkbox" checked={canEraseLines} onChange={() => setCanEraseLines((current) => !current)} />
                                    </label>
                                    <label className="flex min-h-9 items-center justify-between gap-3">
                                        <span className="text-sm font-semibold">이미지</span>
                                        <input type="checkbox" checked={canEraseImages} onChange={() => setCanEraseImages((current) => !current)} />
                                    </label>
                                    <label className="flex min-h-9 items-center justify-between gap-3">
                                        <span className="text-sm font-semibold">텍스트 박스</span>
                                        <input type="checkbox" checked={canEraseTextBoxes} onChange={() => setCanEraseTextBoxes((current) => !current)} />
                                    </label>
                                </div>
                            </div>
                            <div className="rounded-md canvas-settings-section px-3 py-2">
                                <p className="text-xs font-semibold">펜슬 도구 전환</p>
                                <p className="mt-1 text-xs">브라우저가 펜슬 보조 버튼 이벤트를 노출할 때 펜과 지우개를 전환합니다.</p>
                            </div>
                        </div>
                    </div>
                )}
                <div className="canvas-background pointer-events-none absolute inset-0 z-0"
                    data-testid="canvas-background" data-dot-grid={showDotGrid} aria-hidden="true"
                    style={{
                        backgroundSize: `${dotSpacing}px ${dotSpacing}px`,
                        backgroundPosition: `${offset.x}px ${offset.y}px`,
                    }} />

                <div
                    ref={konvaRendererRef}
                    data-testid="canvas-render-surface"
                    data-visible-line-count={drawnLines.filter((line) => line.status !== "deleted").length}
                    className="pointer-events-none absolute inset-0 z-10"
                    style={{ width: viewport.width, height: viewport.height }}
                    aria-hidden="true"
                />

                {richTextBoxes.length > 0 && <div
                    className="pointer-events-none absolute left-0 top-0 z-10 origin-top-left"
                    style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})` }}
                >
                    {richTextBoxes.map(box => <article
                        key={box.id}
                        data-testid="canvas-rich-text-box"
                        className={`canvas-rich-card absolute overflow-hidden rounded-md ${box.format === "svg" ? "" : "px-3 py-2"}`}
                        style={{ left: box.x, top: box.y, width: box.width, height: box.height, color: box.color ?? "#17212b" }}
                    >
                        <CanvasRichText format={box.format} source={box.text} />
                    </article>)}
                </div>}

                <canvas
                    data-testid="canvas-input-surface"
                    data-viewport-x={offset.x}
                    data-viewport-y={offset.y}
                    data-viewport-scale={scale}
                    data-ready={saveState.status !== "loading"}
                    ref={canvasRef}
                    width={viewport.width}
                    height={viewport.height}
                    className="absolute inset-0 z-20 block h-full w-full"
                    style={{
                        backgroundColor: "transparent",
                        touchAction: "none",
                        userSelect: "none",
                        WebkitUserSelect: "none",
                        WebkitTouchCallout: "none",
                        pointerEvents: saveState.status === "loading" ? "none" : "auto",
                        cursor: isMiddleDragging ? "grabbing" : isDrawing ? "crosshair" : tool === "eraser" ? "cell" : tool === "lasso" ? "copy" : tool === "handle" ? "move" : "default",
                    }}
                    aria-disabled={saveState.status === "loading"}
                    onWheel={handleWheel}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                    onLostPointerCapture={handleLostPointerCapture}
                    onPointerLeave={handlePointerUp}
                    onContextMenu={handleContextMenu}
                />

                {fileDropTarget !== undefined && <div
                    className="pointer-events-none absolute inset-1 z-40 flex items-end justify-center rounded-lg border-2 border-dashed border-blue-500 p-4"
                    data-testid="canvas-file-drop-target">
                    <span className="rounded-md bg-white px-3 py-2 text-sm font-semibold text-stone-900 shadow">
                        {fileDropTarget ? "놓아서 텍스트 상자에 넣기" : "놓아서 새 텍스트 상자 만들기"}
                    </span>
                </div>}

                <div
                    data-testid="canvas-viewport-status"
                    className="canvas-viewport-dock" data-canvas-touch-allow="true"
                    title="현재 확대율과 화면 중앙 좌표"
                    aria-label={`확대율 ${zoomPercent}퍼센트, 화면 중앙 좌표 ${Math.round(viewportCenter.x)}, ${Math.round(viewportCenter.y)}`}
                >
                    <div className="canvas-tool-surface" role="group" aria-label="캔버스 확대">
                        <button type="button" className="canvas-icon-button" onClick={() => updateZoom(scale / 1.1)} disabled={scale <= MIN_CANVAS_SCALE} aria-label="축소" title="축소"><Minus size={16} /></button>
                        <button type="button" className="canvas-icon-button canvas-zoom-percent" onClick={() => updateZoom(1)} aria-label="원래 크기" title="원래 크기">{zoomPercent}%</button>
                        <button type="button" className="canvas-icon-button" onClick={() => updateZoom(scale * 1.1)} disabled={scale >= MAX_CANVAS_SCALE} aria-label="확대" title="확대"><Plus size={16} /></button>
                        <span className="canvas-tool-divider" aria-hidden="true" />
                        <button type="button" className="canvas-icon-button" onClick={fitCanvas} aria-label="화면 맞춤" title="화면 맞춤"><Scan size={16} /></button>
                    </div>
                    <div className="canvas-tool-surface">
                        <button type="button" className="canvas-icon-button" onClick={() => setShowDotGrid(current => !current)} aria-label="점 격자 전환" title="점 격자 전환" aria-pressed={showDotGrid}><Grid2X2 size={16} /></button>
                    </div>
                </div>

                <div className="canvas-codex-dock canvas-tool-surface">
                    <button type="button" className="canvas-icon-button" onClick={() => codexDialogRef.current?.showModal()} aria-label="Codex" aria-haspopup="dialog">
                        <Sparkles size={16} aria-hidden="true" /><span>Codex</span><ChevronUp size={13} aria-hidden="true" />
                    </button>
                </div>

                <dialog ref={codexDialogRef} aria-labelledby="canvas-codex-heading" className="canvas-codex-dialog" data-canvas-touch-allow="true"
                    onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
                    onPaste={event => event.stopPropagation()}
                >
                    <div>
                        <h2 id="canvas-codex-heading">Codex</h2>
                        <p>PC 연결 전입니다. PC를 연결하면 Codex를 사용할 수 있습니다.</p>
                        <button type="button" className="canvas-icon-button" autoFocus onClick={() => codexDialogRef.current?.close()} aria-label="Codex 닫기" title="닫기"><X size={18} /></button>
                    </div>
                </dialog>

                {saveState.status !== "loading" && (
                    <CanvasToolPointer key={`tool-pointer:${selectedCanvasId}`} canvasRef={canvasRef} tool={tool === "highlighter" || tool === "rectangle" ? "pen" : tool} pencilOnlyMode={pencilOnlyMode} />
                )}

                {editingTextBox && <CanvasTextBoxEditor
                    key={editingTextBox.id}
                    format={isCanvasRichTextBox(editingTextBox) ? editingTextBox.format : undefined}
                    value={editingTextValue}
                    onChange={updateEditingTextValue}
                    onImport={content => {
                        commitTextBoxEdit(content);
                        setTool("handle");
                    }}
                    onBlur={() => {
                        if (skipTextBlurCommitRef.current) {
                            skipTextBlurCommitRef.current = false;
                            return;
                        }
                        commitTextBoxEdit();
                    }}
                    onCommit={() => { commitTextBoxEdit(); setTool("handle"); }}
                    onCancel={() => { cancelTextBoxEdit(); setTool("handle"); }}
                    position={{
                        left: Math.max(0, Math.min(offset.x + editingTextBox.x * scale, viewport.width - editorWidth)),
                        top: Math.max(0, Math.min(offset.y + editingTextBox.y * scale, viewport.height - editorHeight)),
                        width: editorWidth,
                        height: editorHeight,
                    }}
                    fontSize={Math.min(28, Math.max(12, 16 * scale))}
                />}

                {lassoBounds && (
                    <div
                        className="pointer-events-none absolute z-20 border-2 border-dashed border-blue-500 bg-blue-500/10"
                        style={{
                            left: offset.x + lassoBounds.minX * scale,
                            top: offset.y + lassoBounds.minY * scale,
                            width: Math.max(1, (lassoBounds.maxX - lassoBounds.minX) * scale),
                            height: Math.max(1, (lassoBounds.maxY - lassoBounds.minY) * scale),
                        }}
                    />
                )}
            </div>
            {isPdfReaderVisible && <CanvasPdfReader key={selectedCanvasId} onClose={closePdfReader} />}
            </div>
        </div>
    );
};

export default Canvas;
