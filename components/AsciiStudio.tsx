'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Copy,
  Download,
  FileCode2,
  Film,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  ANIMATION_OPTIONS,
  CHAR_MODE_OPTIONS,
  COLOR_THEMES,
  DEFAULT_SETTINGS,
  getThemeById,
  MULTILINGUAL_LOVE_PHRASES,
  POINTER_OPTIONS,
  SAMPLE_PORTRAITS,
  type AnimationMode,
  type CaptionFont,
  type CharMode,
  type PointerEffect,
  type SamplePortrait,
  type StudioSettings,
  type ThemeId,
} from '@/lib/asciiConfig';
import {
  computeRenderDimensions,
  gridToPlainText,
  measureCharWidthRatio,
  renderAsciiFrame,
  sampleImageToGrid,
  type PointerPoint,
  type RenderDimensions,
  type SampledGrid,
} from '@/lib/asciiEngine';
import { encodeAnimatedGif } from '@/lib/gifEncoder';
import { buildStandaloneHtmlGift } from '@/lib/htmlGiftExporter';
import { StudioSlider } from './StudioSlider';

type PanelTab = 'create' | 'style' | 'motion' | 'export';

interface ToastState {
  id: number;
  message: string;
  tone: 'success' | 'error' | 'info';
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function sanitizeFileSlug(text: string): string {
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return cleaned || 'ascii-love-portrait';
}

function getSupportedVideoMime(): { mimeType: string; ext: string } | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
    } catch {
      // Ignore probe error
    }
  }
  return null;
}

export function AsciiStudio() {
  const [settings, setSettings] = useState<StudioSettings>(DEFAULT_SETTINGS);
  const [activeTab, setActiveTab] = useState<PanelTab>('create');
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState<boolean>(false);
  const [activeSampleId, setActiveSampleId] = useState<string>(SAMPLE_PORTRAITS[0].id);
  const [imageLabel, setImageLabel] = useState<string>('Couple');
  const [imageLoaded, setImageLoaded] = useState<boolean>(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [copiedRecently, setCopiedRecently] = useState<boolean>(false);

  // Export states
  const [gifProgress, setGifProgress] = useState<number | null>(null);
  const [videoProgress, setVideoProgress] = useState<number | null>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  // Toast queue
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Refs for 60 FPS canvas loop without triggering React re-renders
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const gridRef = useRef<SampledGrid | null>(null);
  const dimsRef = useRef<RenderDimensions | null>(null);
  const charRatioRef = useRef<number>(0.6);
  const settingsRef = useRef<StudioSettings>(settings);
  const trailRef = useRef<PointerPoint[]>([]);
  const animTimeRef = useRef<number>(0);
  const decodeTimeRef = useRef<number>(0);
  const lastFrameRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);
  const cancelGifRef = useRef<boolean>(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const videoCancelRef = useRef<boolean>(false);

  const [gridDimensionsLabel, setGridDimensionsLabel] = useState<string>('');

  const theme = useMemo(() => getThemeById(settings.themeId), [settings.themeId]);

  const showToast = useCallback(
    (message: string, tone: ToastState['tone'] = 'success') => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      setToast({ id: Date.now(), message, tone });
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, 2800);
    },
    []
  );

  // Keep live settingsRef synced for animation loop
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // Measure monospace character width ratio and recompute sampled grid
  const rebuildGridAndCanvas = useCallback(() => {
    const img = imageRef.current;
    const canvas = canvasRef.current;
    if (!img || !canvas) return;

    const current = settingsRef.current;
    const ratio = measureCharWidthRatio(current.fontSize);
    charRatioRef.current = ratio;

    const grid = sampleImageToGrid(img, current, ratio);
    gridRef.current = grid;

    const dims = computeRenderDimensions(grid, current, ratio);
    dimsRef.current = dims;

    // Limit internal backing buffer cleanly for sharp display & fast 60 FPS rendering
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const maxDim = 2600;
    const rawScale = Math.min(dpr, maxDim / Math.max(dims.canvasWidth, dims.canvasHeight));
    const scale = Math.max(1, rawScale);

    canvas.width = Math.round(dims.canvasWidth * scale);
    canvas.height = Math.round(dims.canvasHeight * scale);
    canvas.style.aspectRatio = `${dims.canvasWidth} / ${dims.canvasHeight}`;

    setGridDimensionsLabel(`${grid.cols} × ${grid.rows}`);

    // Draw an immediate frame so UI feels instantaneous even when paused
    const ctx = canvas.getContext('2d');
    if (ctx) {
      renderAsciiFrame({
        ctx,
        grid,
        dims,
        settings: current,
        theme: getThemeById(current.themeId),
        time: animTimeRef.current,
        decodeTime: decodeTimeRef.current,
        trail: trailRef.current,
        scale,
      });
    }
  }, []);

  // Recompute grid when sampling or geometry parameters change
  useEffect(() => {
    if (!imageLoaded) return;
    rebuildGridAndCanvas();
  }, [
    imageLoaded,
    settings.cols,
    settings.contrast,
    settings.gamma,
    settings.fontSize,
    settings.lineHeight,
    settings.invert,
    settings.autoContrast,
    settings.caption,
    settings.captionSubtext,
    settings.captionFont,
    rebuildGridAndCanvas,
  ]);

  // Reset decode animation timer when switching into decode mode
  useEffect(() => {
    if (settings.animationMode === 'decode') {
      decodeTimeRef.current = 0;
    }
  }, [settings.animationMode]);

  // Load image from URL (sample or ObjectURL)
  const loadImageSource = useCallback(
    (src: string, label: string, revokeAfterLoad = false) => {
      setImageError(null);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        imageRef.current = img;
        setImageLabel(label);
        setImageLoaded(true);
        decodeTimeRef.current = 0;
        if (revokeAfterLoad) {
          URL.revokeObjectURL(src);
        }
        // Rebuild on next tick after ref/state settle
        requestAnimationFrame(() => rebuildGridAndCanvas());
      };
      img.onerror = () => {
        if (revokeAfterLoad) URL.revokeObjectURL(src);
        setImageError('Could not load that image. Please try a JPG, PNG, or WebP photo.');
        showToast('Failed to load image', 'error');
      };
      img.src = src;
    },
    [rebuildGridAndCanvas, showToast]
  );

  // Load initial stunning couple portrait immediately on mount
  useEffect(() => {
    let cancelled = false;
    const initial = SAMPLE_PORTRAITS[0];
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      imageRef.current = img;
      setImageLabel(initial.label);
      setImageLoaded(true);
      decodeTimeRef.current = 0;
      requestAnimationFrame(() => rebuildGridAndCanvas());
    };
    img.onerror = () => {
      if (cancelled) return;
      setImageError('Could not load the sample portrait.');
    };
    img.src = initial.src;
    return () => {
      cancelled = true;
    };
  }, [rebuildGridAndCanvas]);

  // Main 60 FPS requestAnimationFrame render loop
  useEffect(() => {
    lastFrameRef.current = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastFrameRef.current) / 1000));
      lastFrameRef.current = now;

      const canvas = canvasRef.current;
      const grid = gridRef.current;
      const dims = dimsRef.current;
      const current = settingsRef.current;

      if (canvas && grid && dims) {
        if (current.isPlaying) {
          animTimeRef.current += dt;
          if (current.animationMode === 'decode') {
            decodeTimeRef.current += dt;
          }
        }

        // Age and prune interactive pointer trail smoothly
        const trail = trailRef.current;
        for (let i = trail.length - 1; i >= 0; i--) {
          trail[i].age += dt;
          if (trail[i].age >= trail[i].maxAge) {
            trail.splice(i, 1);
          }
        }

        const scale = canvas.width / dims.canvasWidth || 1;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          renderAsciiFrame({
            ctx,
            grid,
            dims,
            settings: current,
            theme: getThemeById(current.themeId),
            time: animTimeRef.current,
            decodeTime: decodeTimeRef.current,
            trail,
            scale,
          });
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Listen to fullscreen exit via Escape key
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const updateSetting = <K extends keyof StudioSettings>(
    key: K,
    value: StudioSettings[K]
  ) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  const handleSelectSample = (sample: SamplePortrait) => {
    setActiveSampleId(sample.id);
    setSettings((prev) => ({
      ...prev,
      themeId: sample.recommendedTheme,
      caption: sample.recommendedCaption,
    }));
    loadImageSource(sample.src, sample.label, false);
  };

  const handleFile = useCallback(
    (file: File | undefined | null) => {
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        showToast('Please choose an image file (JPG, PNG, or WebP)', 'error');
        return;
      }
      if (file.size > 25 * 1024 * 1024) {
        showToast('Image is too large. Please keep it under 25 MB.', 'error');
        return;
      }
      setActiveSampleId('custom');
      const url = URL.createObjectURL(file);
      const cleanName = file.name.replace(/\.[^.]+$/, '') || 'Custom photo';
      loadImageSource(url, cleanName, true);
      showToast(`Loaded "${cleanName}"`, 'success');
    },
    [loadImageSource, showToast]
  );

  // Drag-and-drop handlers on stage
  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const onDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget === e.target) setIsDragging(false);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    handleFile(file);
  };

  // Interactive pointer/touch tracking on canvas
  const pushPointerPoint = (e: React.PointerEvent<HTMLCanvasElement>, strength = 1) => {
    const canvas = canvasRef.current;
    const dims = dimsRef.current;
    if (!canvas || !dims || settingsRef.current.pointerEffect === 'off') return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const x = ((e.clientX - rect.left) / rect.width) * dims.canvasWidth;
    const y = ((e.clientY - rect.top) / rect.height) * dims.canvasHeight;

    const trail = trailRef.current;
    const prev = trail[trail.length - 1];
    // Avoid flooding array with identical coordinates
    if (prev && Math.hypot(prev.x - x, prev.y - y) < 8 && prev.age < 0.08) {
      prev.age = 0;
      prev.strength = Math.max(prev.strength, strength);
      return;
    }

    trail.push({
      x,
      y,
      age: 0,
      maxAge: settingsRef.current.pointerEffect === 'hearts' ? 0.95 : 0.72,
      strength,
    });
    if (trail.length > 30) trail.shift();
  };

  const handleToggleFullscreen = async () => {
    const stage = stageRef.current;
    if (!stage) return;
    try {
      if (!document.fullscreenElement) {
        await stage.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      showToast('Fullscreen is not available in this window', 'info');
    }
  };

  const handleReplayDecode = () => {
    decodeTimeRef.current = 0;
    setSettings((prev) => ({
      ...prev,
      animationMode: 'decode',
      isPlaying: true,
    }));
  };

  const handleResetTone = () => {
    setSettings((prev) => ({
      ...prev,
      cols: DEFAULT_SETTINGS.cols,
      contrast: DEFAULT_SETTINGS.contrast,
      gamma: DEFAULT_SETTINGS.gamma,
      fontSize: DEFAULT_SETTINGS.fontSize,
      lineHeight: DEFAULT_SETTINGS.lineHeight,
      invert: false,
      autoContrast: true,
    }));
    showToast('Portrait tone reset', 'info');
  };

  // --- EXPORT HANDLERS (100% Client-Side) ---

  const handleDownloadPng = async () => {
    const grid = gridRef.current;
    const dims = dimsRef.current;
    if (!grid || !dims) return;

    try {
      const exportScale = Math.min(
        2.5,
        Math.max(1.5, 2200 / Math.max(dims.canvasWidth, dims.canvasHeight))
      );
      const out = document.createElement('canvas');
      out.width = Math.round(dims.canvasWidth * exportScale);
      out.height = Math.round(dims.canvasHeight * exportScale);
      const ctx = out.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      renderAsciiFrame({
        ctx,
        grid,
        dims,
        settings,
        theme,
        time: animTimeRef.current,
        decodeTime: 10, // Ensure decode mode exports fully revealed
        trail: [],
        scale: exportScale,
      });

      const blob = await new Promise<Blob | null>((resolve) =>
        out.toBlob(resolve, 'image/png', 1)
      );
      if (!blob) throw new Error('PNG generation returned empty file');
      triggerDownload(blob, `${sanitizeFileSlug(settings.caption)}.png`);
      showToast('Downloaded high-resolution PNG', 'success');
    } catch {
      showToast('Unable to export PNG in this browser', 'error');
    }
  };

  const handleCopyText = async () => {
    const grid = gridRef.current;
    if (!grid) return;
    const text = gridToPlainText(grid, settings);

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error('Fallback required');
      }
      setCopiedRecently(true);
      window.setTimeout(() => setCopiedRecently(false), 1800);
      showToast(`Copied ${grid.cols}×${grid.rows} character art`, 'success');
    } catch {
      // Safe legacy fallback for restricted clipboard contexts
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (!ok) throw new Error('Copy failed');
        setCopiedRecently(true);
        window.setTimeout(() => setCopiedRecently(false), 1800);
        showToast('Copied ASCII art to clipboard', 'success');
      } catch {
        showToast('Clipboard access was blocked by the browser', 'error');
      }
    }
  };

  const handleDownloadGif = async () => {
    if (gifProgress !== null) {
      cancelGifRef.current = true;
      return;
    }
    const grid = gridRef.current;
    const dims = dimsRef.current;
    if (!grid || !dims) return;

    cancelGifRef.current = false;
    setGifProgress(0.02);
    setExportStatus('Preparing frames…');

    try {
      // Keep GIF dimensions crisp and lightweight (~640px max side)
      const targetMax = 640;
      const gifScale = Math.min(1, targetMax / Math.max(dims.canvasWidth, dims.canvasHeight));
      const width = Math.max(200, Math.round(dims.canvasWidth * gifScale));
      const height = Math.max(200, Math.round(dims.canvasHeight * gifScale));
      const frameCount = settings.animationMode === 'static' ? 2 : 24;
      const loopDurationSec = settings.animationMode === 'decode' ? 2.6 : 2.4;
      const delayCs = Math.max(4, Math.round((loopDurationSec / frameCount) * 100));

      const blob = await encodeAnimatedGif({
        width,
        height,
        frameCount,
        delayCs,
        theme,
        invert: settings.invert,
        shouldCancel: () => cancelGifRef.current,
        onProgress: (p) => {
          setGifProgress(p);
          setExportStatus(`Encoding GIF · ${Math.round(p * 100)}%`);
        },
        renderFrame: (ctx, frameIndex, totalFrames) => {
          const frac = frameIndex / Math.max(1, totalFrames);
          const frameTime = frac * loopDurationSec;
          const decodeT =
            settings.animationMode === 'decode' ? frac * 2.5 : 10;

          renderAsciiFrame({
            ctx,
            grid,
            dims,
            settings: {
              ...settings,
              speed: settings.animationMode === 'decode' ? 1 : settings.speed,
            },
            theme,
            time: frameTime,
            decodeTime: decodeT,
            trail: [],
            scale: gifScale,
            drawAmbientGlow: false, // Clean background keeps LZW file size compact
          });
        },
      });

      if (blob) {
        triggerDownload(blob, `${sanitizeFileSlug(settings.caption)}.gif`);
        showToast('Downloaded animated GIF loop', 'success');
      } else {
        showToast('GIF export cancelled', 'info');
      }
    } catch {
      showToast('Failed to encode animated GIF', 'error');
    } finally {
      setGifProgress(null);
      setExportStatus(null);
      cancelGifRef.current = false;
    }
  };

  const handleDownloadVideo = async () => {
    if (videoProgress !== null) {
      videoCancelRef.current = true;
      mediaRecorderRef.current?.stop();
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;

    const supported = getSupportedVideoMime();
    if (!supported || typeof canvas.captureStream !== 'function') {
      showToast(
        'Video recording is not supported in this browser. Try GIF or PNG instead.',
        'error'
      );
      return;
    }

    videoCancelRef.current = false;
    const durationMs = 4500;
    const wasPlaying = settingsRef.current.isPlaying;
    if (!wasPlaying) updateSetting('isPlaying', true);
    if (settingsRef.current.animationMode === 'decode') {
      decodeTimeRef.current = 0;
    }

    try {
      const stream = canvas.captureStream(30);
      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(stream, {
        mimeType: supported.mimeType,
        videoBitsPerSecond: 3_500_000,
      });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      const start = performance.now();
      setVideoProgress(0.01);
      setExportStatus(`Recording .${supported.ext} loop…`);

      const progressInterval = window.setInterval(() => {
        const elapsed = performance.now() - start;
        const p = Math.min(1, elapsed / durationMs);
        setVideoProgress(p);
        setExportStatus(`Recording .${supported.ext} · ${Math.round(p * 100)}%`);
      }, 80);

      await new Promise<void>((resolve, reject) => {
        recorder.onstop = () => {
          window.clearInterval(progressInterval);
          resolve();
        };
        recorder.onerror = () => {
          window.clearInterval(progressInterval);
          reject(new Error('Recorder error'));
        };
        recorder.start(120);
        window.setTimeout(() => {
          if (recorder.state !== 'inactive') recorder.stop();
        }, durationMs);
      });

      stream.getTracks().forEach((t) => t.stop());

      if (videoCancelRef.current) {
        showToast('Video recording cancelled', 'info');
      } else {
        const blob = new Blob(chunks, { type: supported.mimeType });
        if (blob.size < 1000) throw new Error('Empty video');
        triggerDownload(blob, `${sanitizeFileSlug(settings.caption)}.${supported.ext}`);
        showToast(`Downloaded 4.5s .${supported.ext} video`, 'success');
      }
    } catch {
      showToast('Could not record video. Try downloading a GIF instead.', 'error');
    } finally {
      mediaRecorderRef.current = null;
      setVideoProgress(null);
      setExportStatus(null);
      videoCancelRef.current = false;
      if (!wasPlaying) updateSetting('isPlaying', false);
    }
  };

  const handleDownloadHtmlGift = () => {
    const grid = gridRef.current;
    if (!grid) return;
    try {
      const html = buildStandaloneHtmlGift(grid, settings, theme);
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      triggerDownload(blob, `${sanitizeFileSlug(settings.caption)}-gift.html`);
      showToast('Downloaded standalone single-file HTML gift', 'success');
    } catch {
      showToast('Failed to generate HTML gift file', 'error');
    }
  };

  // --- Shared Control Panel Contents ---
  const renderPanelBody = () => (
    <div className="flex flex-col h-full">
      {/* Segmented panel tabs */}
      <div className="px-4 pt-3 pb-2 shrink-0">
        <div
          role="tablist"
          aria-label="Studio controls"
          className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-zinc-900/90 border border-white/[0.06]"
        >
          {(
            [
              { id: 'create', label: 'Create' },
              { id: 'style', label: 'Style' },
              { id: 'motion', label: 'Motion' },
              { id: 'export', label: 'Export' },
            ] as { id: PanelTab; label: string }[]
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-zinc-800 text-zinc-50 shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable controls area */}
      <div className="flex-1 overflow-y-auto px-4 pb-6 pt-2 space-y-6">
        {activeTab === 'create' && (
          <>
            {/* Image upload drop zone */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-zinc-200">
                  Portrait Source
                </h2>
                <span className="text-[11px] text-zinc-500 truncate max-w-[140px]">
                  {imageLabel}
                </span>
              </div>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full group flex flex-col items-center justify-center gap-2 py-5 px-4 rounded-xl border border-dashed border-white/15 bg-white/[0.02] hover:bg-white/[0.05] hover:border-rose-400/50 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
              >
                <div className="w-9 h-9 rounded-full bg-zinc-900 border border-white/10 flex items-center justify-center text-zinc-300 group-hover:text-rose-400 transition-colors">
                  <Upload className="w-4 h-4" />
                </div>
                <div className="text-center">
                  <p className="text-xs font-medium text-zinc-200">
                    Upload photo or drag onto canvas
                  </p>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    JPG, PNG, or WebP · Stays 100% private in browser
                  </p>
                </div>
              </button>

              {imageError && (
                <p className="text-xs text-rose-400">{imageError}</p>
              )}

              {/* Sample portrait quick switcher */}
              <div className="grid grid-cols-3 gap-2">
                {SAMPLE_PORTRAITS.map((sample) => {
                  const isActive = activeSampleId === sample.id;
                  return (
                    <button
                      key={sample.id}
                      type="button"
                      onClick={() => handleSelectSample(sample)}
                      className={`group relative overflow-hidden rounded-lg border text-left transition-all cursor-pointer ${
                        isActive
                          ? 'border-rose-500/80 ring-1 ring-rose-500/40'
                          : 'border-white/[0.08] hover:border-white/25'
                      }`}
                    >
                      <div className="aspect-[3/4] w-full bg-zinc-900 relative overflow-hidden">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={sample.src}
                          alt={sample.label}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover opacity-85 group-hover:opacity-100 group-hover:scale-105 transition-all duration-300"
                        />
                        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-2 pb-1.5 pt-5">
                          <span className="text-[11px] font-medium text-zinc-100 block truncate">
                            {sample.label}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Hairline divider */}
            <div className="border-t border-white/[0.06]" />

            {/* Text & Symbol Mode Selector */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-zinc-200">
                  Character Mode
                </h2>
                <span className="text-[11px] text-zinc-500">5 presets</span>
              </div>

              <div className="space-y-1.5">
                {CHAR_MODE_OPTIONS.map((opt) => {
                  const active = settings.charMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateSetting('charMode', opt.id)}
                      className={`w-full text-left px-3 py-2.5 rounded-lg border transition-all cursor-pointer flex items-start justify-between gap-2 ${
                        active
                          ? 'bg-zinc-800/80 border-rose-500/50 text-zinc-50'
                          : 'bg-transparent border-white/[0.06] text-zinc-300 hover:bg-white/[0.03] hover:border-white/15'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium leading-tight">
                          {opt.label}
                        </div>
                        <div className="text-[11px] text-zinc-500 mt-0.5 leading-snug">
                          {opt.description}
                        </div>
                      </div>
                      <span className="font-mono text-[10px] text-zinc-400 whitespace-nowrap shrink-0 mt-0.5">
                        {opt.preview}
                      </span>
                    </button>
                  );
                })}
              </div>

              {settings.charMode === 'custom' && (
                <div className="pt-1 space-y-1.5">
                  <label
                    htmlFor="custom-message-input"
                    className="text-xs font-medium text-zinc-300 block"
                  >
                    Custom phrase or name
                  </label>
                  <input
                    id="custom-message-input"
                    type="text"
                    value={settings.customText}
                    onChange={(e) => updateSetting('customText', e.target.value)}
                    placeholder="e.g., Maya & Leo · Forever · "
                    className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-rose-500 font-mono"
                  />
                </div>
              )}

              {settings.charMode === 'multilingual' && (
                <div className="pt-1">
                  <p className="text-[11px] text-zinc-500 leading-relaxed">
                    Streams {MULTILINGUAL_LOVE_PHRASES.length} languages across the portrait, including{' '}
                    <span className="text-zinc-300">
                      Te Amo, Je t&apos;aime, Aishiteru, Saranghae, Main Tumse Pyaar Karta Hoon
                    </span>{' '}
                    and more.
                  </p>
                </div>
              )}
            </section>
          </>
        )}

        {activeTab === 'style' && (
          <>
            {/* Color Themes */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-zinc-200">
                  Color Theme
                </h2>
                <span className="text-[11px] text-zinc-500">{theme.label}</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {COLOR_THEMES.map((t) => {
                  const active = settings.themeId === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => updateSetting('themeId', t.id as ThemeId)}
                      className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg border text-left transition-all cursor-pointer ${
                        active
                          ? 'bg-zinc-800/80 border-white/30 text-zinc-50'
                          : 'bg-transparent border-white/[0.06] text-zinc-400 hover:text-zinc-200 hover:border-white/15'
                      }`}
                    >
                      <span
                        className="w-4 h-4 rounded-full shrink-0 border border-white/20"
                        style={{ background: t.swatchGradient }}
                        aria-hidden="true"
                      />
                      <span className="text-xs font-medium truncate">
                        {t.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            <div className="border-t border-white/[0.06]" />

            {/* Portrait Tone Sliders */}
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-zinc-200">
                  Portrait & Grid
                </h2>
                <button
                  type="button"
                  onClick={handleResetTone}
                  className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              </div>

              <StudioSlider
                id="slider-cols"
                label="Density / Columns"
                value={settings.cols}
                min={60}
                max={240}
                step={2}
                accentColor={theme.accentHex}
                formatValue={(v) => `${v} cols`}
                onChange={(v) => updateSetting('cols', v)}
              />

              <StudioSlider
                id="slider-contrast"
                label="Contrast"
                value={settings.contrast}
                min={0.5}
                max={2.4}
                step={0.05}
                accentColor={theme.accentHex}
                formatValue={(v) => `${v.toFixed(2)}×`}
                onChange={(v) => updateSetting('contrast', v)}
              />

              <StudioSlider
                id="slider-gamma"
                label="Gamma"
                value={settings.gamma}
                min={0.45}
                max={2.2}
                step={0.05}
                accentColor={theme.accentHex}
                formatValue={(v) => v.toFixed(2)}
                onChange={(v) => updateSetting('gamma', v)}
              />

              <StudioSlider
                id="slider-font"
                label="Font Size"
                value={settings.fontSize}
                min={6}
                max={20}
                step={1}
                accentColor={theme.accentHex}
                formatValue={(v) => `${v}px`}
                onChange={(v) => updateSetting('fontSize', v)}
              />

              <StudioSlider
                id="slider-lh"
                label="Line Height"
                value={settings.lineHeight}
                min={0.8}
                max={1.5}
                step={0.05}
                accentColor={theme.accentHex}
                formatValue={(v) => v.toFixed(2)}
                onChange={(v) => updateSetting('lineHeight', v)}
              />

              {/* Toggle switches */}
              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.autoContrast}
                  onClick={() =>
                    updateSetting('autoContrast', !settings.autoContrast)
                  }
                  className="w-full flex items-center justify-between py-1.5 text-left cursor-pointer group"
                >
                  <div>
                    <span className="text-xs font-medium text-zinc-200 block">
                      Face-friendly auto-contrast
                    </span>
                    <span className="text-[11px] text-zinc-500">
                      Balances highlights & shadow contours
                    </span>
                  </div>
                  <span
                    className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border transition-colors ${
                      settings.autoContrast
                        ? 'bg-rose-500 border-rose-500'
                        : 'bg-zinc-800 border-white/15'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform mt-[1px] ${
                        settings.autoContrast
                          ? 'translate-x-[17px]'
                          : 'translate-x-[1px]'
                      }`}
                    />
                  </span>
                </button>

                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.invert}
                  onClick={() => updateSetting('invert', !settings.invert)}
                  className="w-full flex items-center justify-between py-1.5 text-left cursor-pointer group"
                >
                  <div>
                    <span className="text-xs font-medium text-zinc-200 block">
                      Invert canvas (light paper mode)
                    </span>
                    <span className="text-[11px] text-zinc-500">
                      Switch between dark studio & print light
                    </span>
                  </div>
                  <span
                    className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border transition-colors ${
                      settings.invert
                        ? 'bg-rose-500 border-rose-500'
                        : 'bg-zinc-800 border-white/15'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform mt-[1px] ${
                        settings.invert
                          ? 'translate-x-[17px]'
                          : 'translate-x-[1px]'
                      }`}
                    />
                  </span>
                </button>
              </div>
            </section>

            <div className="border-t border-white/[0.06]" />

            {/* Optional Caption Overlay */}
            <section className="space-y-3">
              <h2 className="text-xs font-semibold text-zinc-200">
                Caption Overlay
              </h2>
              <div className="space-y-2.5">
                <div>
                  <label
                    htmlFor="caption-input"
                    className="text-[11px] text-zinc-400 block mb-1"
                  >
                    Main dedication
                  </label>
                  <input
                    id="caption-input"
                    type="text"
                    value={settings.caption}
                    onChange={(e) => updateSetting('caption', e.target.value)}
                    placeholder="For My Favorite Person"
                    className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-rose-500"
                  />
                </div>
                <div>
                  <label
                    htmlFor="subtext-input"
                    className="text-[11px] text-zinc-400 block mb-1"
                  >
                    Subtitle or date
                  </label>
                  <input
                    id="subtext-input"
                    type="text"
                    value={settings.captionSubtext}
                    onChange={(e) =>
                      updateSetting('captionSubtext', e.target.value)
                    }
                    placeholder="e.g., December 24, 2026"
                    className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-rose-500"
                  />
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'serif', label: 'Serif' },
                      { id: 'sans', label: 'Sans' },
                      { id: 'mono', label: 'Mono' },
                    ] as { id: CaptionFont; label: string }[]
                  ).map((f) => {
                    const active = settings.captionFont === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => updateSetting('captionFont', f.id)}
                        className={`py-1.5 text-xs rounded-md border transition-colors cursor-pointer ${
                          active
                            ? 'bg-zinc-800 border-white/25 text-zinc-100'
                            : 'bg-transparent border-white/[0.06] text-zinc-400 hover:text-zinc-200'
                        } ${
                          f.id === 'serif'
                            ? 'font-serif italic'
                            : f.id === 'mono'
                            ? 'font-mono'
                            : 'font-sans'
                        }`}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          </>
        )}

        {activeTab === 'motion' && (
          <>
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-zinc-200">
                  Animation Mode
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    updateSetting('isPlaying', !settings.isPlaying)
                  }
                  className="inline-flex items-center gap-1.5 text-[11px] font-medium text-rose-400 hover:text-rose-300 transition-colors cursor-pointer"
                >
                  {settings.isPlaying ? (
                    <>
                      <Pause className="w-3 h-3" /> Pause
                    </>
                  ) : (
                    <>
                      <Play className="w-3 h-3" /> Play
                    </>
                  )}
                </button>
              </div>

              <div className="space-y-1.5">
                {ANIMATION_OPTIONS.map((opt) => {
                  const active = settings.animationMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        updateSetting('animationMode', opt.id as AnimationMode);
                        if (opt.id === 'decode') {
                          decodeTimeRef.current = 0;
                          updateSetting('isPlaying', true);
                        }
                      }}
                      className={`w-full text-left px-3 py-2.5 rounded-lg border transition-all flex items-center justify-between gap-2 cursor-pointer ${
                        active
                          ? 'bg-zinc-800/80 border-rose-500/50 text-zinc-50'
                          : 'bg-transparent border-white/[0.06] text-zinc-300 hover:bg-white/[0.03] hover:border-white/15'
                      }`}
                    >
                      <div>
                        <span className="text-xs font-medium block">
                          {opt.label}
                        </span>
                        <span className="text-[11px] text-zinc-500">
                          {opt.description}
                        </span>
                      </div>
                      {active && opt.id === 'decode' && (
                        <span
                          onClick={(e) => {
                            e.stopPropagation();
                            decodeTimeRef.current = 0;
                          }}
                          className="text-[11px] text-rose-400 hover:text-rose-300 font-medium whitespace-nowrap shrink-0"
                        >
                          Replay
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="pt-3">
                <StudioSlider
                  id="slider-speed"
                  label="Animation Speed"
                  value={settings.speed}
                  min={0.2}
                  max={3.0}
                  step={0.1}
                  accentColor={theme.accentHex}
                  formatValue={(v) => `${v.toFixed(1)}×`}
                  onChange={(v) => updateSetting('speed', v)}
                />
              </div>
            </section>

            <div className="border-t border-white/[0.06]" />

            {/* Interactive Touch / Mouse Effect */}
            <section className="space-y-3">
              <div>
                <h2 className="text-xs font-semibold text-zinc-200">
                  Touch & Cursor Effect
                </h2>
                <p className="text-[11px] text-zinc-500 mt-1">
                  Slide a finger or move your cursor over the portrait to create a live trail.
                </p>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {POINTER_OPTIONS.map((opt) => {
                  const active = settings.pointerEffect === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        updateSetting('pointerEffect', opt.id as PointerEffect)
                      }
                      className={`py-2 px-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-zinc-800 border-rose-500/50 text-zinc-50'
                          : 'bg-transparent border-white/[0.06] text-zinc-400 hover:text-zinc-200 hover:border-white/15'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </section>
          </>
        )}

        {activeTab === 'export' && (
          <section className="space-y-3">
            <div>
              <h2 className="text-xs font-semibold text-zinc-200">
                Download & Share
              </h2>
              <p className="text-[11px] text-zinc-500 mt-1">
                Everything renders directly in your browser. Captions are included automatically in visual exports.
              </p>
            </div>

            <div className="space-y-2.5 pt-1">
              {/* High-res PNG */}
              <button
                type="button"
                onClick={handleDownloadPng}
                className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl bg-rose-500 hover:bg-rose-400 text-white transition-colors cursor-pointer text-left"
              >
                <ImageIcon className="w-4 h-4 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold">Download PNG</div>
                  <div className="text-[11px] text-rose-100/85">
                    Crisp high-resolution still portrait
                  </div>
                </div>
                <Download className="w-3.5 h-3.5 shrink-0 opacity-85" />
              </button>

              {/* Animated GIF */}
              <button
                type="button"
                onClick={handleDownloadGif}
                className="w-full flex flex-col gap-2 px-3.5 py-3 rounded-xl border border-white/10 bg-zinc-900/70 hover:bg-zinc-800/80 text-zinc-100 transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-3 w-full">
                  <Sparkles className="w-4 h-4 shrink-0 text-rose-400" />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold">
                      {gifProgress !== null ? 'Cancel GIF Export' : 'Download Animated GIF'}
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      {gifProgress !== null
                        ? exportStatus || 'Encoding…'
                        : 'Looping GIF encoded client-side'}
                    </div>
                  </div>
                  {gifProgress !== null ? (
                    <span className="font-mono text-[11px] tabular-nums text-rose-400">
                      {Math.round(gifProgress * 100)}%
                    </span>
                  ) : (
                    <Download className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
                  )}
                </div>
                {gifProgress !== null && (
                  <div className="w-full h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full bg-rose-500 transition-all duration-150"
                      style={{ width: `${Math.max(4, gifProgress * 100)}%` }}
                    />
                  </div>
                )}
              </button>

              {/* Video Loop */}
              <button
                type="button"
                onClick={handleDownloadVideo}
                className="w-full flex flex-col gap-2 px-3.5 py-3 rounded-xl border border-white/10 bg-zinc-900/70 hover:bg-zinc-800/80 text-zinc-100 transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-3 w-full">
                  <Film className="w-4 h-4 shrink-0 text-zinc-300" />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold">
                      {videoProgress !== null
                        ? 'Stop & Save Video'
                        : 'Download Video (.webm / .mp4)'}
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      {videoProgress !== null
                        ? exportStatus || 'Recording…'
                        : '4.5-second 30 fps canvas capture'}
                    </div>
                  </div>
                  {videoProgress !== null ? (
                    <span className="font-mono text-[11px] tabular-nums text-rose-400">
                      {Math.round(videoProgress * 100)}%
                    </span>
                  ) : (
                    <Download className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
                  )}
                </div>
                {videoProgress !== null && (
                  <div className="w-full h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full bg-rose-500 transition-all duration-100"
                      style={{ width: `${Math.max(4, videoProgress * 100)}%` }}
                    />
                  </div>
                )}
              </button>

              {/* Copy ASCII Text */}
              <button
                type="button"
                onClick={handleCopyText}
                className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl border border-white/10 bg-zinc-900/70 hover:bg-zinc-800/80 text-zinc-100 transition-colors cursor-pointer text-left"
              >
                {copiedRecently ? (
                  <Check className="w-4 h-4 shrink-0 text-emerald-400" />
                ) : (
                  <Copy className="w-4 h-4 shrink-0 text-zinc-300" />
                )}
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold">
                    {copiedRecently ? 'Copied to Clipboard' : 'Copy ASCII Text'}
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    Raw {gridDimensionsLabel || 'character'} matrix for messages
                  </div>
                </div>
              </button>

              {/* Standalone Single-File HTML Gift */}
              <button
                type="button"
                onClick={handleDownloadHtmlGift}
                className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl border border-white/10 bg-zinc-900/70 hover:bg-zinc-800/80 text-zinc-100 transition-colors cursor-pointer text-left"
              >
                <FileCode2 className="w-4 h-4 shrink-0 text-zinc-300" />
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold">
                    Download Single HTML Gift
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    Self-contained interactive keepsake page
                  </div>
                </div>
                <Download className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
              </button>
            </div>
          </section>
        )}
      </div>

      {/* Quiet studio footer info inside sidebar */}
      <div className="px-4 py-3 border-t border-white/[0.06] flex items-center justify-between text-[11px] text-zinc-500 font-mono tabular-nums shrink-0">
        <span>{gridDimensionsLabel || 'Loading…'}</span>
        <span>{settings.charMode === 'multilingual' ? '15 languages' : settings.themeId}</span>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen h-[100dvh] w-full flex flex-col bg-[#09090b] text-zinc-100 overflow-hidden">
      {/* Hidden global file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          handleFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {/* Clean 3-Zone Top Bar */}
      <header className="h-14 shrink-0 flex items-center justify-between gap-4 md:gap-8 px-4 md:px-6 border-b border-white/[0.08] bg-[#09090b]/95 backdrop-blur-md z-30">
        {/* Zone 1: Single-line brand wordmark */}
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-semibold tracking-tight text-zinc-50 text-base whitespace-nowrap shrink-0">
            ASCII Love Studio
          </span>
        </div>

        {/* Zone 2: Concise single-line tab anchors (desktop) */}
        <nav
          aria-label="Workspace sections"
          className="hidden md:flex items-center gap-6 text-sm font-medium"
        >
          {(
            [
              { id: 'create', label: 'Create' },
              { id: 'style', label: 'Style' },
              { id: 'motion', label: 'Motion' },
              { id: 'export', label: 'Export' },
            ] as { id: PanelTab; label: string }[]
          ).map((item) => {
            const active = activeTab === item.id && sidebarOpen;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  if (!sidebarOpen) setSidebarOpen(true);
                }}
                className={`relative py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'text-zinc-50'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute inset-x-0 -bottom-[15px] h-[2px] bg-rose-500" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className="md:hidden inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-200 bg-zinc-900 border border-white/10 rounded-lg hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Controls
          </button>
          <button
            type="button"
            onClick={handleDownloadPng}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-rose-500 hover:bg-rose-400 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Download PNG</span>
            <span className="sm:hidden">PNG</span>
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        {/* Desktop Collapsible Left Control Panel */}
        <motion.aside
          initial={false}
          animate={{ width: sidebarOpen ? 344 : 0 }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          className="hidden md:flex shrink-0 flex-col bg-[#121216] border-r border-white/[0.08] overflow-hidden z-20"
          aria-hidden={!sidebarOpen}
        >
          <div className="w-[344px] h-full flex flex-col">
            {renderPanelBody()}
          </div>
        </motion.aside>

        {/* Centered Interactive Canvas Stage */}
        <main
          ref={stageRef}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
          className={`flex-1 min-w-0 min-h-0 relative flex flex-col items-center justify-center p-4 sm:p-6 md:p-8 overflow-hidden transition-colors duration-300 ${
            settings.invert ? 'bg-[#ebe8e4]' : 'bg-[#09090b]'
          }`}
        >
          {/* Ambient radial theme glow behind canvas stage */}
          {!settings.invert && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 transition-opacity duration-500"
              style={{
                background: `radial-gradient(circle at 50% 48%, ${theme.glowRgba} 0%, transparent 58%)`,
              }}
            />
          )}

          {/* Subtle panel toggle on top-left of desktop stage */}
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label={sidebarOpen ? 'Hide controls' : 'Show controls'}
            title={sidebarOpen ? 'Hide controls' : 'Show controls'}
            className="hidden md:inline-flex items-center gap-1.5 absolute top-4 left-4 z-20 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#121216]/85 hover:bg-[#1a1a21] text-zinc-300 hover:text-zinc-50 border border-white/10 backdrop-blur-md transition-colors cursor-pointer"
          >
            {sidebarOpen ? (
              <PanelLeftClose className="w-3.5 h-3.5" />
            ) : (
              <>
                <PanelLeftOpen className="w-3.5 h-3.5" />
                <span>Controls</span>
              </>
            )}
          </button>

          {/* Drag-and-drop overlay */}
          <AnimatePresence>
            {isDragging && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-4 z-30 rounded-2xl border-2 border-dashed border-rose-500 bg-zinc-950/85 backdrop-blur-sm flex flex-col items-center justify-center gap-2 pointer-events-none"
              >
                <Upload className="w-8 h-8 text-rose-400" />
                <p className="text-sm font-medium text-zinc-100">
                  Drop your portrait to transform it
                </p>
                <p className="text-xs text-zinc-400">
                  Processed locally in your browser
                </p>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Live Interactive ASCII Portrait Canvas */}
          <div className="relative z-10 flex-1 min-h-0 w-full flex items-center justify-center">
            <canvas
              ref={canvasRef}
              onPointerMove={(e) => pushPointerPoint(e, 1)}
              onPointerDown={(e) => pushPointerPoint(e, 1.35)}
              onPointerLeave={() => {
                // Allow existing ripples to naturally decay
              }}
              aria-label={`Interactive animated ASCII portrait in ${settings.charMode} mode`}
              className="max-w-full max-h-full w-auto h-auto rounded-xl shadow-[0_24px_80px_rgba(0,0,0,0.65)] ring-1 ring-white/[0.08] touch-none cursor-crosshair select-none"
            />
          </div>

          {/* Compact bottom playback & quick action toolbar */}
          <div className="relative z-20 mt-4 shrink-0 flex items-center gap-1 p-1.5 rounded-xl bg-[#121216]/90 border border-white/[0.09] backdrop-blur-md shadow-xl max-w-full overflow-x-auto">
            <button
              type="button"
              onClick={() => updateSetting('isPlaying', !settings.isPlaying)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-100 hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              aria-label={settings.isPlaying ? 'Pause animation' : 'Play animation'}
            >
              {settings.isPlaying ? (
                <>
                  <Pause className="w-3.5 h-3.5 text-rose-400" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 text-rose-400" />
                  <span>Play</span>
                </>
              )}
            </button>

            <span className="w-px h-4 bg-white/10 shrink-0" aria-hidden="true" />

            <button
              type="button"
              onClick={handleReplayDecode}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-zinc-50 hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Play Matrix decode reveal"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Decode</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-zinc-50 hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Upload another portrait"
            >
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Photo</span>
            </button>

            <button
              type="button"
              onClick={handleCopyText}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-zinc-50 hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Copy ASCII text"
            >
              {copiedRecently ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">Copy</span>
            </button>

            <span className="w-px h-4 bg-white/10 shrink-0 hidden sm:block" aria-hidden="true" />

            <button
              type="button"
              onClick={handleToggleFullscreen}
              className="hidden sm:inline-flex items-center justify-center p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08] transition-colors shrink-0 cursor-pointer"
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen preview'}
              title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen preview'}
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </main>
      </div>

      {/* Mobile Slide-Over Control Drawer */}
      <AnimatePresence>
        {mobileDrawerOpen && (
          <div className="md:hidden fixed inset-0 z-50 flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileDrawerOpen(false)}
              className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            />
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              className="relative mt-auto w-full h-[80dvh] rounded-t-2xl bg-[#121216] border-t border-white/10 flex flex-col shadow-2xl overflow-hidden"
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.06] shrink-0">
                <span className="text-sm font-semibold text-zinc-100">
                  Studio Controls
                </span>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  aria-label="Close controls"
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 min-h-0">{renderPanelBody()}</div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Clean Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            role="status"
            aria-live="polite"
            className={`fixed bottom-6 right-6 z-[60] flex items-center gap-2.5 px-4 py-2.5 rounded-xl text-xs font-medium shadow-2xl border backdrop-blur-md ${
              toast.tone === 'error'
                ? 'bg-rose-950/90 border-rose-500/40 text-rose-100'
                : toast.tone === 'info'
                ? 'bg-zinc-900/95 border-white/15 text-zinc-100'
                : 'bg-zinc-900/95 border-emerald-500/35 text-zinc-100'
            }`}
          >
            {toast.tone === 'error' ? (
              <X className="w-3.5 h-3.5 text-rose-400 shrink-0" />
            ) : (
              <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            )}
            <span>{toast.message}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
