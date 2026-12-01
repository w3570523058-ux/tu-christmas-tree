import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LuxuryHud } from './components/hud/LuxuryHud';
import { LuxuryScene } from './components/three/LuxuryScene';
import { useHandGesture } from './hooks/useHandGesture';
import { PolaroidPhotoMeta, TreeMode } from './types/tree';
import { generatePolaroidMetadata } from './utils/polaroidTextures';

export default function App() {
  const [mode, setMode] = useState<TreeMode>('CHAOS');
  const [photos, setPhotos] = useState<PolaroidPhotoMeta[]>(() =>
    generatePolaroidMetadata()
  );
  const [focusedPhotoId, setFocusedPhotoId] = useState<number | null>(null);
  const [textActive, setTextActive] = useState(false);
  const [cameraResetTrigger, setCameraResetTrigger] = useState(0);
  const objectUrlsRef = useRef<string[]>([]);
  const introTimerRef = useRef<number | null>(null);
  const textStartTimerRef = useRef<number | null>(null);
  const textEndTimerRef = useRef<number | null>(null);
  const returnTimerRef = useRef<number | null>(null);
  const returningPhotoRef = useRef(false);
  const lastOpenedIdxRef = useRef(-1);
  const photosRef = useRef<PolaroidPhotoMeta[]>(photos);
  photosRef.current = photos;
  const modeRef = useRef<TreeMode>(mode);
  modeRef.current = mode;
  const focusedPhotoIdRef = useRef<number | null>(focusedPhotoId);
  focusedPhotoIdRef.current = focusedPhotoId;

  const clearIntroTimer = useCallback(() => {
    if (introTimerRef.current !== null) {
      window.clearTimeout(introTimerRef.current);
      introTimerRef.current = null;
    }
  }, []);

  const clearReturnTimer = useCallback(() => {
    if (returnTimerRef.current !== null) {
      window.clearTimeout(returnTimerRef.current);
      returnTimerRef.current = null;
    }
  }, []);

  const clearTextTimers = useCallback(() => {
    if (textStartTimerRef.current !== null) {
      window.clearTimeout(textStartTimerRef.current);
      textStartTimerRef.current = null;
    }
    if (textEndTimerRef.current !== null) {
      window.clearTimeout(textEndTimerRef.current);
      textEndTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    introTimerRef.current = window.setTimeout(() => {
      introTimerRef.current = null;
      setMode('FORMED');
    }, 2200);
    return () => {
      clearIntroTimer();
      clearTextTimers();
      clearReturnTimer();
    };
  }, [clearIntroTimer, clearTextTimers, clearReturnTimer]);

  const focusedPhoto = useMemo(
    () =>
      focusedPhotoId !== null
        ? photos.find((p) => p.id === focusedPhotoId) ?? null
        : null,
    [focusedPhotoId, photos]
  );

  const beginPhotoReturn = useCallback(() => {
    if (focusedPhotoIdRef.current === null) return;
    returningPhotoRef.current = true;
    clearReturnTimer();
    returnTimerRef.current = window.setTimeout(() => {
      returnTimerRef.current = null;
      returningPhotoRef.current = false;
    }, 950);
    setFocusedPhotoId(null);
  }, [clearReturnTimer]);

  const handlePolaroidReturnComplete = useCallback(() => {
    if (focusedPhotoIdRef.current !== null) return;
    clearReturnTimer();
    returningPhotoRef.current = false;
  }, [clearReturnTimer]);

  const handleModeChange = useCallback(
    (nextMode: TreeMode) => {
      clearIntroTimer();
      clearReturnTimer();
      returningPhotoRef.current = false;
      setMode(nextMode);
      if (nextMode === 'FORMED') {
        clearTextTimers();
        setTextActive(false);
        setFocusedPhotoId(null);
      }
    },
    [clearIntroTimer, clearReturnTimer, clearTextTimers]
  );

  // Hand gestures ignore OPEN / CLOSED until focused Polaroid has finished flying back
  const handleGestureModeChange = useCallback(
    (nextMode: TreeMode) => {
      if (focusedPhotoIdRef.current !== null || returningPhotoRef.current) {
        return;
      }
      handleModeChange(nextMode);
    },
    [handleModeChange]
  );

  const handleGestureOpenPalm = useCallback(() => {
    if (focusedPhotoIdRef.current !== null || returningPhotoRef.current) {
      return;
    }
    clearIntroTimer();
    clearTextTimers();
    setTextActive(false);
  }, [clearIntroTimer, clearTextTimers]);

  const handlePinchOpen = useCallback(() => {
    const list = photosRef.current;
    if (
      focusedPhotoIdRef.current !== null ||
      returningPhotoRef.current ||
      list.length === 0
    ) {
      return;
    }
    clearIntroTimer();
    const nextIdx = (lastOpenedIdxRef.current + 1) % list.length;
    lastOpenedIdxRef.current = nextIdx;
    setFocusedPhotoId(list[nextIdx].id);
  }, [clearIntroTimer]);

  const handlePinchClose = useCallback(() => {
    beginPhotoReturn();
  }, [beginPhotoReturn]);

  const handleVictoryTrigger = useCallback(() => {
    if (focusedPhotoIdRef.current !== null || returningPhotoRef.current) {
      return;
    }
    clearIntroTimer();
    clearTextTimers();
    const wasFormed = modeRef.current === 'FORMED';
    setFocusedPhotoId(null);
    setMode('CHAOS');
    setTextActive(false);

    // Scatter outward first if coming from tree, then spell MERRY CHRISTMAS, hold 3s, and scatter again
    const startDelay = wasFormed ? 360 : 80;
    textStartTimerRef.current = window.setTimeout(() => {
      textStartTimerRef.current = null;
      setTextActive(true);
      // ~0.8s crisp convergence + 3.2s clear hold in midair = 4000ms before scattering again
      textEndTimerRef.current = window.setTimeout(() => {
        textEndTimerRef.current = null;
        setTextActive(false);
      }, 4000);
    }, startDelay);
  }, [clearIntroTimer, clearTextTimers]);

  const handleReplayIntro = useCallback(() => {
    clearIntroTimer();
    clearTextTimers();
    clearReturnTimer();
    returningPhotoRef.current = false;
    setTextActive(false);
    setFocusedPhotoId(null);
    setMode('CHAOS');
    setCameraResetTrigger((n) => n + 1);
    introTimerRef.current = window.setTimeout(() => {
      introTimerRef.current = null;
      setMode('FORMED');
    }, 1800);
  }, [clearIntroTimer, clearTextTimers, clearReturnTimer]);

  const { videoRef, overlayCanvasRef, gestureState, gestureRef, toggleCamera, stopCamera } =
    useHandGesture({
      currentMode: mode,
      onModeChange: handleGestureModeChange,
      onPinchOpen: handlePinchOpen,
      onPinchClose: handlePinchClose,
      onOpenPalm: handleGestureOpenPalm,
      onVictoryTrigger: handleVictoryTrigger,
    });

  const handleSelectPhoto = useCallback(
    (photo: PolaroidPhotoMeta | null) => {
      if (!photo) {
        beginPhotoReturn();
        return;
      }
      if (focusedPhotoIdRef.current === photo.id) {
        beginPhotoReturn();
        return;
      }
      const idx = photosRef.current.findIndex((p) => p.id === photo.id);
      if (idx >= 0) {
        lastOpenedIdxRef.current = idx;
      }
      clearReturnTimer();
      returningPhotoRef.current = false;
      setFocusedPhotoId(photo.id);
    },
    [beginPhotoReturn, clearReturnTimer]
  );

  const handleUploadPhotos = useCallback((files: FileList) => {
    const newUrls: string[] = [];
    const fileArr = Array.from(files);
    fileArr.forEach((file) => {
      const url = URL.createObjectURL(file);
      newUrls.push(url);
      objectUrlsRef.current.push(url);
    });

    if (newUrls.length === 0) return;

    setPhotos((prev) =>
      prev.map((item, idx) => {
        if (idx % Math.max(1, Math.floor(prev.length / newUrls.length)) === 0 || idx < newUrls.length) {
          const uploadIdx = idx % newUrls.length;
          const rawName = fileArr[uploadIdx]?.name?.replace(/\.[^/.]+$/, '') || '圣诞美好回忆';
          return {
            ...item,
            imageUrl: newUrls[uploadIdx],
            caption: rawName.slice(0, 26),
            location: '专属回忆',
          };
        }
        return item;
      })
    );
  }, []);

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  const handleResetCamera = useCallback(() => {
    setFocusedPhotoId(null);
    setCameraResetTrigger((n) => n + 1);
  }, []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#020916]">
      <LuxuryScene
        mode={mode}
        photos={photos}
        focusedPhotoId={focusedPhotoId}
        textActive={textActive}
        gestureRef={gestureRef}
        handDetected={gestureState.handDetected}
        cameraResetTrigger={cameraResetTrigger}
        onSelectPhoto={handleSelectPhoto}
        onClearFocus={beginPhotoReturn}
        onPolaroidReturnComplete={handlePolaroidReturnComplete}
      />
      <LuxuryHud
        mode={mode}
        textActive={textActive}
        onModeChange={handleModeChange}
        onReplayIntro={handleReplayIntro}
        gestureState={gestureState}
        onToggleCamera={toggleCamera}
        onStopCamera={stopCamera}
        videoRef={videoRef}
        overlayCanvasRef={overlayCanvasRef}
        focusedPhoto={focusedPhoto}
        onSelectPhoto={handleSelectPhoto}
        photos={photos}
        onUploadPhotos={handleUploadPhotos}
        onResetCamera={handleResetCamera}
      />
    </main>
  );
}
