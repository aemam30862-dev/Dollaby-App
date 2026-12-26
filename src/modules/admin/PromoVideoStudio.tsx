import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Film,
  Loader2,
  Mic,
  Music,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase';
import {
  buildDefaultPromoScenes,
  renderPromoFrame,
  type PromoBrandOptions,
  type PromoFormat,
  type PromoScene,
  type PromoSceneKey,
} from '../../lib/promoRenderer';
import { BannerNotice } from '../../components/ui/EmptyState';
import type { SystemSettings } from '../../types/domain';

type PromoVoiceName = 'Charon' | 'Fenrir' | 'Puck' | 'Kore' | 'Zephyr';
type PromoStyleKey = 'egyptian_marketing' | 'modern_standard';

const VOICE_OPTIONS: Array<{ value: PromoVoiceName; label: string; desc: string }> = [
  { value: 'Charon', label: 'شيرون — صوت رجالي إذاعي عميق', desc: 'الأكثر فخامة للإعلانات' },
  { value: 'Fenrir', label: 'فنرير — صوت رجالي حماسي', desc: 'مناسب للريلز السريعة' },
  { value: 'Puck', label: 'باك — صوت شبابي ودود', desc: 'قريب ومقنع للعملاء' },
  { value: 'Kore', label: 'كوري — صوت نسائي هادئ', desc: 'واضح ومريح' },
  { value: 'Zephyr', label: 'زيفير — صوت نسائي مشرق', desc: 'حيوي وعصري' },
];

const STYLE_OPTIONS: Array<{ value: PromoStyleKey; label: string }> = [
  { value: 'egyptian_marketing', label: 'لهجة مصرية تسويقية' },
  { value: 'modern_standard', label: 'فصحى إعلانية فخمة' },
];

interface PromoVideoStudioProps {
  settings: SystemSettings;
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = window.atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function startAmbientMusicBed(
  ctx: AudioContext,
  destination: AudioNode,
  startAt: number,
  durationSec: number
): () => void {
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.0001, startAt);
  master.gain.linearRampToValueAtTime(0.028, startAt + Math.min(1.4, durationSec * 0.15));
  master.gain.setValueAtTime(0.028, Math.max(startAt + 1.5, startAt + durationSec - 1.6));
  master.gain.linearRampToValueAtTime(0.0001, startAt + durationSec);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(560, startAt);
  filter.Q.setValueAtTime(0.7, startAt);

  master.connect(filter);
  filter.connect(destination);

  // Subtle warm modern chord voicings (C maj9 -> A min9 -> F maj7 -> G sus4)
  const chordFreqs = [
    [130.81, 196.0, 246.94, 293.66],
    [110.0, 164.81, 196.0, 246.94],
    [87.31, 130.81, 164.81, 220.0],
    [98.0, 146.83, 196.0, 261.63],
  ];

  const oscs: OscillatorNode[] = [];
  const beatLen = 5.5;
  const totalChords = Math.max(1, Math.ceil(durationSec / beatLen));

  for (let i = 0; i < totalChords; i += 1) {
    const t0 = startAt + i * beatLen;
    const tEnd = Math.min(startAt + durationSec + 0.1, t0 + beatLen + 0.35);
    const freqs = chordFreqs[i % chordFreqs.length];
    const chordGain = ctx.createGain();
    chordGain.gain.setValueAtTime(0.0001, t0);
    chordGain.gain.linearRampToValueAtTime(1, t0 + 0.9);
    chordGain.gain.setValueAtTime(1, Math.max(t0 + 1, tEnd - 1.0));
    chordGain.gain.linearRampToValueAtTime(0.0001, tEnd);
    chordGain.connect(master);

    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f, t0);
      osc.detune.setValueAtTime(idx % 2 === 0 ? -3 : 3, t0);
      const voiceGain = ctx.createGain();
      voiceGain.gain.setValueAtTime(idx === 0 ? 0.36 : 0.18, t0);
      osc.connect(voiceGain);
      voiceGain.connect(chordGain);
      osc.start(t0);
      osc.stop(tEnd + 0.05);
      oscs.push(osc);
    });
  }

  return () => {
    try {
      oscs.forEach((o) => {
        try {
          o.stop();
        } catch {
          // already stopped
        }
      });
      master.disconnect();
      filter.disconnect();
    } catch {
      // ignore teardown errors
    }
  };
}

export function PromoVideoStudio({ settings }: PromoVideoStudioProps) {
  const [format, setFormat] = useState<PromoFormat>('vertical');
  const [voice, setVoice] = useState<PromoVoiceName>('Charon');
  const [styleKey, setStyleKey] = useState<PromoStyleKey>('egyptian_marketing');
  const [musicEnabled, setMusicEnabled] = useState(true);
  const [cityLabel, setCityLabel] = useState('بنها');
  const [phoneLabel, setPhoneLabel] = useState(settings.supportPhone || '');
  const [scenes, setScenes] = useState<PromoScene[]>(() => buildDefaultPromoScenes('بنها'));

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [generatingKey, setGeneratingKey] = useState<PromoSceneKey | null>(null);
  const [generatingAll, setGeneratingAll] = useState(false);
  const [genProgressText, setGenProgressText] = useState<string | null>(null);

  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  const [notice, setNotice] = useState<{ tone: 'success' | 'error' | 'info'; message: string } | null>(
    null
  );
  const [playingSceneAudioKey, setPlayingSceneAudioKey] = useState<PromoSceneKey | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const playStartClockRef = useRef<number>(0);
  const playStartOffsetRef = useRef<number>(0);
  const activePreviewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewMusicCtxRef = useRef<AudioContext | null>(null);
  const stopPreviewMusicRef = useRef<(() => void) | null>(null);
  const lastTriggeredSceneRef = useRef<number>(-1);
  const sceneAudioRef = useRef<HTMLAudioElement | null>(null);
  const cancelExportRef = useRef(false);
  const fontsReadyRef = useRef(false);

  const brand = useMemo<PromoBrandOptions>(
    () => ({
      companyNameAr: settings.companyNameAr || 'دولابي',
      companyNameEn: settings.companyNameEn || 'DOLABY',
      cityLabel: cityLabel.trim() || 'بنها',
      phoneLabel: phoneLabel.trim(),
      tokenRateLabel: settings.tokenUnitValue ? `${settings.tokenUnitValue} ج.م` : '',
      vodafoneLabel: settings.vodafoneCashNumber || '',
      instapayLabel: settings.instapayHandle || '',
    }),
    [
      settings.companyNameAr,
      settings.companyNameEn,
      settings.tokenUnitValue,
      settings.vodafoneCashNumber,
      settings.instapayHandle,
      cityLabel,
      phoneLabel,
    ]
  );

  const timeline = useMemo(() => {
    let cursor = 0;
    const segments = scenes.map((scene, index) => {
      const dur = Math.max(2, scene.durationSec);
      const start = cursor;
      cursor += dur;
      return { scene, index, start, end: cursor, duration: dur };
    });
    return { segments, totalDuration: cursor };
  }, [scenes]);

  const activeSegment = useMemo(() => {
    const found = timeline.segments.find((s) => currentTime >= s.start && currentTime < s.end);
    return found || timeline.segments[timeline.segments.length - 1];
  }, [timeline, currentTime]);

  const generatedCount = useMemo(
    () => scenes.filter((s) => Boolean(s.audioBase64)).length,
    [scenes]
  );

  const canvasWidth = format === 'vertical' ? 1080 : 1920;
  const canvasHeight = format === 'vertical' ? 1920 : 1080;

  const stopPreviewAudio = useCallback(() => {
    if (activePreviewAudioRef.current) {
      activePreviewAudioRef.current.pause();
      activePreviewAudioRef.current.src = '';
      activePreviewAudioRef.current = null;
    }
    if (stopPreviewMusicRef.current) {
      stopPreviewMusicRef.current();
      stopPreviewMusicRef.current = null;
    }
    if (previewMusicCtxRef.current) {
      void previewMusicCtxRef.current.close().catch(() => {});
      previewMusicCtxRef.current = null;
    }
    lastTriggeredSceneRef.current = -1;
  }, []);

  const stopSingleSceneAudio = useCallback(() => {
    if (sceneAudioRef.current) {
      sceneAudioRef.current.pause();
      sceneAudioRef.current.src = '';
      sceneAudioRef.current = null;
    }
    setPlayingSceneAudioKey(null);
  }, []);

  useEffect(() => {
    let active = true;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (active) fontsReadyRef.current = true;
      });
    } else {
      fontsReadyRef.current = true;
    }
    return () => {
      active = false;
      cancelExportRef.current = true;
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      stopPreviewAudio();
      stopSingleSceneAudio();
    };
  }, [stopPreviewAudio, stopSingleSceneAudio]);

  // Draw current frame whenever time/format/scenes/brand changes while paused
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    if (canvas.width !== canvasWidth) canvas.width = canvasWidth;
    if (canvas.height !== canvasHeight) canvas.height = canvasHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx || !activeSegment) return;

    const localTime = Math.max(0, currentTime - activeSegment.start);
    const overall =
      timeline.totalDuration > 0 ? Math.min(1, currentTime / timeline.totalDuration) : 0;

    renderPromoFrame(
      ctx,
      activeSegment.scene,
      activeSegment.index,
      timeline.segments.length,
      localTime,
      overall,
      format,
      brand
    );
  }, [currentTime, activeSegment, timeline, format, brand, canvasWidth, canvasHeight]);

  // Trigger scene voiceover playback during live preview
  const playSceneVoiceDuringPreview = useCallback((scene: PromoScene, localOffsetSec: number) => {
    if (activePreviewAudioRef.current) {
      activePreviewAudioRef.current.pause();
      activePreviewAudioRef.current = null;
    }
    if (!scene.audioBase64) return;
    const mime = scene.audioMime || 'audio/wav';
    const audio = new Audio(`data:${mime};base64,${scene.audioBase64}`);
    audio.volume = 1;
    if (localOffsetSec > 0.15) {
      audio.currentTime = Math.max(0, localOffsetSec);
    }
    activePreviewAudioRef.current = audio;
    void audio.play().catch(() => {
      // Autoplay blocked or interrupted — user can hit play again
    });
  }, []);

  // Playback RAF loop
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      stopPreviewAudio();
      return;
    }

    stopSingleSceneAudio();
    playStartClockRef.current = performance.now();
    playStartOffsetRef.current = currentTime >= timeline.totalDuration - 0.1 ? 0 : currentTime;
    lastTriggeredSceneRef.current = -1;

    if (musicEnabled) {
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        previewMusicCtxRef.current = ctx;
        const remaining = Math.max(2, timeline.totalDuration - playStartOffsetRef.current);
        stopPreviewMusicRef.current = startAmbientMusicBed(ctx, ctx.destination, ctx.currentTime, remaining);
      } catch {
        // Ignore if AudioContext unavailable
      }
    }

    const tick = (now: number) => {
      const elapsed = (now - playStartClockRef.current) / 1000;
      const nextTime = playStartOffsetRef.current + elapsed;

      if (nextTime >= timeline.totalDuration) {
        setCurrentTime(timeline.totalDuration);
        setIsPlaying(false);
        return;
      }

      const seg =
        timeline.segments.find((s) => nextTime >= s.start && nextTime < s.end) ||
        timeline.segments[timeline.segments.length - 1];

      if (seg && seg.index !== lastTriggeredSceneRef.current) {
        lastTriggeredSceneRef.current = seg.index;
        playSceneVoiceDuringPreview(seg.scene, Math.max(0, nextTime - seg.start));
      }

      setCurrentTime(nextTime);
      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      stopPreviewAudio();
    };
    // Intentionally exclude currentTime from deps so loop doesn't restart every frame
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, timeline, musicEnabled, playSceneVoiceDuringPreview, stopPreviewAudio, stopSingleSceneAudio]);

  const decodeWavDuration = async (audioBase64: string): Promise<number | null> => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      try {
        const buffer = base64ToArrayBuffer(audioBase64);
        const decoded = await ctx.decodeAudioData(buffer.slice(0));
        return decoded.duration;
      } finally {
        await ctx.close().catch(() => {});
      }
    } catch {
      return null;
    }
  };

  const generateVoiceForScene = async (scene: PromoScene): Promise<boolean> => {
    const cleanText = scene.voiceScript.trim();
    if (cleanText.length < 2) {
      setNotice({ tone: 'error', message: `اكتب نص التعليق الصوتي للمشهد «${scene.badge}» أولاً.` });
      return false;
    }

    const res = await authFetch('/api/promo/voiceover', {
      method: 'POST',
      body: JSON.stringify({
        text: cleanText,
        voice,
        styleKey,
      }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      audioBase64?: string;
      mimeType?: string;
      error?: string;
    };

    if (!res.ok || !data.audioBase64) {
      throw new Error(data.error || 'تعذر توليد التعليق الصوتي لهذا المشهد.');
    }

    const decodedDur = await decodeWavDuration(data.audioBase64);
    const nextDuration = decodedDur
      ? Math.max(4, Math.ceil((decodedDur + 0.65) * 10) / 10)
      : scene.durationSec;

    setScenes((prev) =>
      prev.map((item) =>
        item.key === scene.key
          ? {
              ...item,
              audioBase64: data.audioBase64,
              audioMime: data.mimeType || 'audio/wav',
              durationSec: nextDuration,
            }
          : item
      )
    );
    return true;
  };

  const handleGenerateSingle = async (scene: PromoScene) => {
    if (generatingAll || generatingKey || exporting) return;
    setIsPlaying(false);
    setNotice(null);
    setGeneratingKey(scene.key);
    try {
      const ok = await generateVoiceForScene(scene);
      if (ok) {
        setNotice({
          tone: 'success',
          message: `تم توليد الصوت العربي للمشهد «${scene.badge}» وضبط مدته تلقائياً.`,
        });
      }
    } catch (err) {
      setNotice({
        tone: 'error',
        message: err instanceof Error ? err.message : 'تعذر توليد الصوت حالياً.',
      });
    } finally {
      setGeneratingKey(null);
    }
  };

  const handleGenerateAll = async () => {
    if (generatingAll || generatingKey || exporting) return;
    setIsPlaying(false);
    stopSingleSceneAudio();
    setNotice(null);
    setGeneratingAll(true);

    let successCount = 0;
    try {
      for (let i = 0; i < scenes.length; i += 1) {
        const scene = scenes[i];
        setGeneratingKey(scene.key);
        setGenProgressText(`جاري توليد المشهد ${i + 1} من ${scenes.length}...`);
        await generateVoiceForScene(scene);
        successCount += 1;
      }
      setCurrentTime(0);
      setNotice({
        tone: 'success',
        message: `تم توليد التعليق الصوتي لكل المشاهد (${successCount} من ${scenes.length}). اضغط معاينة أو صدّر الفيديو MP4 مباشرة!`,
      });
    } catch (err) {
      setNotice({
        tone: 'error',
        message:
          err instanceof Error
            ? `${err.message} (اكتمل ${successCount} من ${scenes.length} مشاهد)`
            : 'توقف توليد الصوت. يمكنك المحاولة مجدداً.',
      });
    } finally {
      setGeneratingKey(null);
      setGeneratingAll(false);
      setGenProgressText(null);
    }
  };

  const handleTogglePlay = () => {
    if (exporting) return;
    if (isPlaying) {
      setIsPlaying(false);
    } else {
      if (currentTime >= timeline.totalDuration - 0.1) {
        setCurrentTime(0);
      }
      setIsPlaying(true);
    }
  };

  const handleRestart = () => {
    setIsPlaying(false);
    stopPreviewAudio();
    setCurrentTime(0);
  };

  const handlePlaySceneAudio = (scene: PromoScene) => {
    if (!scene.audioBase64) return;
    if (playingSceneAudioKey === scene.key) {
      stopSingleSceneAudio();
      return;
    }
    setIsPlaying(false);
    stopSingleSceneAudio();
    const audio = new Audio(`data:${scene.audioMime || 'audio/wav'};base64,${scene.audioBase64}`);
    sceneAudioRef.current = audio;
    setPlayingSceneAudioKey(scene.key);
    audio.onended = () => setPlayingSceneAudioKey(null);
    audio.onerror = () => setPlayingSceneAudioKey(null);
    void audio.play().catch(() => setPlayingSceneAudioKey(null));
  };

  const handleDownloadSceneWav = (scene: PromoScene) => {
    if (!scene.audioBase64) return;
    const buffer = base64ToArrayBuffer(scene.audioBase64);
    const blob = new Blob([buffer], { type: scene.audioMime || 'audio/wav' });
    triggerBlobDownload(blob, `dolaby-scene-${scene.key}.wav`);
  };

  const handleUpdateScene = (key: PromoSceneKey, patch: Partial<PromoScene>) => {
    setScenes((prev) =>
      prev.map((scene) => {
        if (scene.key !== key) return scene;
        // If script changes, clear old audio warning? Keep audio until regenerated or clear only if empty
        return { ...scene, ...patch };
      })
    );
  };

  const handleResetScripts = () => {
    setIsPlaying(false);
    stopPreviewAudio();
    stopSingleSceneAudio();
    setScenes(buildDefaultPromoScenes(cityLabel.trim() || 'بنها'));
    setCurrentTime(0);
    setNotice({ tone: 'info', message: 'تمت إعادة ضبط المشاهد والنصوص إلى النسخة الأساسية.' });
  };

  const handleJumpToScene = (startSec: number) => {
    setIsPlaying(false);
    stopPreviewAudio();
    setCurrentTime(startSec + 0.05);
  };

  const handleExportVideo = async () => {
    if (exporting || generatingAll) return;
    if (typeof MediaRecorder === 'undefined') {
      setNotice({
        tone: 'error',
        message: 'متصفحك الحالي لا يدعم تسجيل الفيديو مباشرة. استخدم Chrome أو Edge على الكمبيوتر أو أندرويد.',
      });
      return;
    }

    setIsPlaying(false);
    stopPreviewAudio();
    stopSingleSceneAudio();
    setNotice(null);
    setExporting(true);
    setExportProgress(2);
    setExportStatus('جاري تجهيز الخطوط والصوت العربي بدقة عالية...');
    cancelExportRef.current = false;

    let audioCtx: AudioContext | null = null;
    let stopBed: (() => void) | null = null;

    try {
      if (typeof document !== 'undefined' && document.fonts?.ready) {
        await document.fonts.ready;
      }

      const renderCanvas = document.createElement('canvas');
      renderCanvas.width = canvasWidth;
      renderCanvas.height = canvasHeight;
      const ctx = renderCanvas.getContext('2d');
      if (!ctx) throw new Error('تعذر إنشاء مساحة رسم الفيديو.');

      // Draw frame 0 before starting capture
      renderPromoFrame(
        ctx,
        timeline.segments[0].scene,
        0,
        timeline.segments.length,
        0,
        0,
        format,
        brand
      );

      const canvasStream = renderCanvas.captureStream(30);
      const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtx = new AudioCtx();
      const dest = audioCtx.createMediaStreamDestination();
      const hasAnyAudio = generatedCount > 0 || musicEnabled;

      if (hasAnyAudio) {
        const audioStartAt = audioCtx.currentTime + 0.12;
        if (musicEnabled) {
          stopBed = startAmbientMusicBed(audioCtx, dest, audioStartAt, timeline.totalDuration);
        }
        for (const seg of timeline.segments) {
          if (!seg.scene.audioBase64) continue;
          const rawBuf = base64ToArrayBuffer(seg.scene.audioBase64);
          const decoded = await audioCtx.decodeAudioData(rawBuf.slice(0));
          const source = audioCtx.createBufferSource();
          source.buffer = decoded;
          source.connect(dest);
          source.start(audioStartAt + seg.start);
        }
        const audioTrack = dest.stream.getAudioTracks()[0];
        if (audioTrack) tracks.push(audioTrack);
      }

      const combinedStream = new MediaStream(tracks);
      const preferredTypes = [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=vp9',
        'video/webm',
      ];
      const mimeType =
        preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';

      const recorder = new MediaRecorder(combinedStream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: format === 'vertical' ? 4_500_000 : 5_500_000,
        audioBitsPerSecond: 128_000,
      });

      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      const recordingDone = new Promise<Blob>((resolve, reject) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType || 'video/webm' }));
        recorder.onerror = () => reject(new Error('حدث خطأ أثناء تسجيل الفيديو.'));
      });

      setExportStatus('جاري تسجيل الفيديو بجودة كاملة — أبقِ هذه الصفحة مفتوحة لحظات...');
      recorder.start(250);

      const startWall = performance.now();
      const totalMs = timeline.totalDuration * 1000;

      await new Promise<void>((resolve) => {
        const renderStep = () => {
          if (cancelExportRef.current) {
            resolve();
            return;
          }
          const elapsedMs = performance.now() - startWall;
          const elapsedSec = Math.min(timeline.totalDuration, elapsedMs / 1000);
          const seg =
            timeline.segments.find((s) => elapsedSec >= s.start && elapsedSec < s.end) ||
            timeline.segments[timeline.segments.length - 1];

          renderPromoFrame(
            ctx,
            seg.scene,
            seg.index,
            timeline.segments.length,
            Math.max(0, elapsedSec - seg.start),
            timeline.totalDuration > 0 ? elapsedSec / timeline.totalDuration : 1,
            format,
            brand
          );

          setExportProgress(Math.min(82, Math.round((elapsedMs / totalMs) * 80) + 2));

          if (elapsedMs >= totalMs) {
            resolve();
            return;
          }
          window.setTimeout(renderStep, 32);
        };
        renderStep();
      });

      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
      const webmBlob = await recordingDone;

      if (stopBed) {
        stopBed();
        stopBed = null;
      }
      if (audioCtx) {
        await audioCtx.close().catch(() => {});
        audioCtx = null;
      }

      if (cancelExportRef.current) return;

      const suffix = format === 'vertical' ? '9x16' : '16x9';
      setExportProgress(88);
      setExportStatus('جاري تحويل الفيديو إلى صيغة MP4 متوافقة مع ريلز وتيك توك وواتساب...');

      try {
        const convRes = await authFetch('/api/promo/convert-mp4', {
          method: 'POST',
          headers: { 'Content-Type': 'video/webm' },
          body: webmBlob,
        });

        if (!convRes.ok) {
          throw new Error('conversion_failed');
        }

        const mp4Blob = await convRes.blob();
        setExportProgress(100);
        triggerBlobDownload(mp4Blob, `dolaby-promo-${suffix}.mp4`);
        setNotice({
          tone: 'success',
          message: `تم تصدير وتحميل الفيديو بنجاح (dolaby-promo-${suffix}.mp4) جاهز للنشر على ريلز وتيك توك وفيسبوك وواتساب!`,
        });
      } catch {
        setExportProgress(100);
        triggerBlobDownload(webmBlob, `dolaby-promo-${suffix}.webm`);
        setNotice({
          tone: 'info',
          message: `تم حفظ الفيديو بصيغة WebM عالية الجودة (dolaby-promo-${suffix}.webm) لأن التحويل إلى MP4 لم يكتمل على الخادم.`,
        });
      }
    } catch (err) {
      setNotice({
        tone: 'error',
        message: err instanceof Error ? err.message : 'تعذر تصدير الفيديو حالياً.',
      });
    } finally {
      if (stopBed) stopBed();
      if (audioCtx) {
        await audioCtx.close().catch(() => {});
      }
      setExporting(false);
      setExportStatus(null);
      setExportProgress(0);
    }
  };

  const overallPercent =
    timeline.totalDuration > 0 ? Math.min(100, (currentTime / timeline.totalDuration) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Header Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-lg bg-teal-50 border border-teal-200 px-2.5 py-1 text-xs font-bold text-[#0D9488]">
              <Film className="h-4 w-4" />
              <span>استوديو الفيديو التسويقي</span>
            </div>
            <h2 className="text-xl font-extrabold text-[#0F2540]">
              اصنع فيديو تعريفي لدولابي بصوت عربي احترافي
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 max-w-2xl">
              اعرض شاشات التطبيق الحقيقية مع تعليق صوتي عربي طبيعي، وصدّر فيديو MP4 جاهز للنشر على
              إنستغرام ريلز، تيك توك، فيسبوك، وحالات واتساب.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={generatingAll || exporting}
              onClick={handleResetScripts}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>إعادة ضبط النصوص</span>
            </button>
            <button
              type="button"
              disabled={generatingAll || generatingKey !== null || exporting}
              onClick={() => void handleGenerateAll()}
              className="min-h-[40px] inline-flex items-center gap-2 rounded-xl bg-[#0F2540] px-4 text-xs font-bold text-white hover:bg-[#163254] disabled:opacity-60 cursor-pointer"
            >
              {generatingAll ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4 text-teal-300" />
              )}
              <span>{generatingAll && genProgressText ? genProgressText : 'توليد الصوت العربي لكل المشاهد'}</span>
            </button>
          </div>
        </div>

        {/* Studio Controls Bar */}
        <div className="mt-5 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3 pt-4 border-t border-slate-100">
          {/* Format Toggle */}
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1.5">مقاس الفيديو</label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={exporting}
                onClick={() => setFormat('vertical')}
                className={`min-h-[38px] rounded-lg border text-[11px] font-bold transition-colors cursor-pointer ${
                  format === 'vertical'
                    ? 'border-[#0D9488] bg-[#0D9488] text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                9:16 ريلز وتيك توك
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => setFormat('horizontal')}
                className={`min-h-[38px] rounded-lg border text-[11px] font-bold transition-colors cursor-pointer ${
                  format === 'horizontal'
                    ? 'border-[#0D9488] bg-[#0D9488] text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                16:9 يوتيوب وفيسبوك
              </button>
            </div>
          </div>

          {/* Voice Select */}
          <div>
            <label htmlFor="promo-voice" className="block text-[11px] font-bold text-slate-500 mb-1.5">
              صوت المعلّق العربي
            </label>
            <select
              id="promo-voice"
              value={voice}
              disabled={generatingAll || exporting}
              onChange={(e) => setVoice(e.target.value as PromoVoiceName)}
              className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-[#0F2540]"
            >
              {VOICE_OPTIONS.map((v) => (
                <option key={v.value} value={v.value}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>

          {/* Dialect / Style */}
          <div>
            <label htmlFor="promo-style" className="block text-[11px] font-bold text-slate-500 mb-1.5">
              أسلوب الإلقاء
            </label>
            <select
              id="promo-style"
              value={styleKey}
              disabled={generatingAll || exporting}
              onChange={(e) => setStyleKey(e.target.value as PromoStyleKey)}
              className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-[#0F2540]"
            >
              {STYLE_OPTIONS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          {/* City Label */}
          <div>
            <label htmlFor="promo-city" className="block text-[11px] font-bold text-slate-500 mb-1.5">
              المدينة الظاهرة في الفيديو
            </label>
            <input
              id="promo-city"
              type="text"
              value={cityLabel}
              disabled={exporting}
              onChange={(e) => setCityLabel(e.target.value)}
              placeholder="مثال: بنها"
              className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs text-[#0F2540]"
            />
          </div>

          {/* Phone + Music Toggle */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 xl:grid-cols-[1fr_auto] gap-2 items-end">
            <div>
              <label htmlFor="promo-phone" className="block text-[11px] font-bold text-slate-500 mb-1.5">
                رقم التواصل في الخاتمة
              </label>
              <input
                id="promo-phone"
                type="text"
                dir="ltr"
                value={phoneLabel}
                disabled={exporting}
                onChange={(e) => setPhoneLabel(e.target.value)}
                placeholder="010..."
                className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-mono text-[#0F2540]"
              />
            </div>
            <button
              type="button"
              onClick={() => setMusicEnabled((v) => !v)}
              title="خلفية موسيقية هادئة"
              className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-bold cursor-pointer ${
                musicEnabled
                  ? 'border-[#0D9488] bg-teal-50 text-[#0F766E]'
                  : 'border-slate-300 bg-white text-slate-500'
              }`}
            >
              <Music className="h-4 w-4" />
              <span className="xl:hidden">موسيقى هادئة</span>
            </button>
          </div>
        </div>
      </section>

      {notice && (
        <BannerNotice
          tone={notice.tone}
          message={notice.message}
          onDismiss={() => setNotice(null)}
        />
      )}

      {/* Main Workspace Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(320px,430px)_1fr] gap-6 items-start">
        {/* Sticky Preview & Export Column */}
        <div className="lg:sticky lg:top-20 space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-[#0F2540]">
                معاينة حية · {format === 'vertical' ? '9:16 عمودي' : '16:9 أفقي'}
              </span>
              <span className="font-mono text-slate-500">
                {generatedCount} / {scenes.length} صوت جاهز
              </span>
            </div>

            <div className="flex items-center justify-center rounded-xl bg-[#09182B] p-3">
              <canvas
                ref={previewCanvasRef}
                width={canvasWidth}
                height={canvasHeight}
                className={
                  format === 'vertical'
                    ? 'h-[470px] w-auto max-w-full rounded-lg shadow-lg'
                    : 'w-full h-auto max-h-[340px] rounded-lg shadow-lg'
                }
              />
            </div>

            {/* Scrubber & Transport */}
            <div className="space-y-2.5">
              <input
                type="range"
                min={0}
                max={timeline.totalDuration}
                step={0.1}
                value={currentTime}
                disabled={exporting}
                onChange={(e) => {
                  setIsPlaying(false);
                  stopPreviewAudio();
                  setCurrentTime(Number(e.target.value));
                }}
                aria-label="تقديم وتأخير الفيديو"
                className="w-full accent-[#0D9488] cursor-pointer"
              />
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-500">
                <span>{formatSec(currentTime)}</span>
                <span className="font-sans text-[#0F2540] font-semibold">
                  مشهد {activeSegment.index + 1}: {activeSegment.scene.badge}
                </span>
                <span>{formatSec(timeline.totalDuration)}</span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={exporting}
                  onClick={handleTogglePlay}
                  className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0D9488] px-4 text-xs font-bold text-white hover:bg-[#0F766E] disabled:opacity-60 cursor-pointer"
                >
                  {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                  <span>{isPlaying ? 'إيقاف المعاينة' : 'تشغيل المعاينة'}</span>
                </button>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={handleRestart}
                  title="من البداية"
                  className="min-h-[42px] w-[42px] inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => setMusicEnabled((v) => !v)}
                  title={musicEnabled ? 'كتم الخلفية الموسيقية' : 'تشغيل الخلفية الموسيقية'}
                  className="min-h-[42px] w-[42px] inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  {musicEnabled ? <Volume2 className="h-4 w-4 text-[#0D9488]" /> : <VolumeX className="h-4 w-4 text-slate-400" />}
                </button>
              </div>
            </div>

            {/* Scene Quick Jump Strip */}
            <div className="grid grid-cols-6 gap-1.5">
              {timeline.segments.map((seg) => {
                const isActive = activeSegment.index === seg.index;
                return (
                  <button
                    key={seg.scene.key}
                    type="button"
                    disabled={exporting}
                    onClick={() => handleJumpToScene(seg.start)}
                    className={`rounded-lg py-1.5 text-[11px] font-bold border transition-colors cursor-pointer ${
                      isActive
                        ? 'border-[#0F2540] bg-[#0F2540] text-white'
                        : seg.scene.audioBase64
                          ? 'border-teal-200 bg-teal-50 text-[#0F766E]'
                          : 'border-slate-200 bg-slate-50 text-slate-500'
                    }`}
                  >
                    {seg.index + 1}
                  </button>
                );
              })}
            </div>

            {/* Progress / Export Button */}
            <div className="pt-2 border-t border-slate-100 space-y-2.5">
              {exporting && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#0F2540]">
                    <span>{exportStatus || 'جاري التصدير...'}</span>
                    <span className="font-mono">{exportProgress}%</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full bg-[#0D9488] transition-all duration-200"
                      style={{ width: `${exportProgress}%` }}
                    />
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={exporting || generatingAll}
                onClick={() => void handleExportVideo()}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F2540] px-5 text-sm font-extrabold text-white hover:bg-[#163254] disabled:opacity-60 cursor-pointer shadow-sm"
              >
                {exporting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4 text-teal-300" />
                )}
                <span>
                  {exporting
                    ? 'جاري تجهيز ملف MP4...'
                    : `تصدير وتحميل الفيديو MP4 (${format === 'vertical' ? '9:16' : '16:9'})`}
                </span>
              </button>

              {generatedCount < scenes.length && (
                <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  للحصول على أفضل نتيجة بصوت عربي كامل، اضغط «توليد الصوت العربي لكل المشاهد» قبل
                  تصدير الفيديو. (إجمالي التقدم: {Math.round(overallPercent)}%)
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Editable Scene Cards */}
        <div className="space-y-4">
          {timeline.segments.map(({ scene, index, start }) => {
            const isGeneratingThis = generatingKey === scene.key;
            const isPlayingThis = playingSceneAudioKey === scene.key;
            const isActiveScene = activeSegment.index === index;

            return (
              <div
                key={scene.key}
                className={`rounded-2xl border bg-white p-4 sm:p-5 space-y-3 transition-colors ${
                  isActiveScene ? 'border-[#0D9488]' : 'border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => handleJumpToScene(start)}
                    className="flex items-center gap-2.5 text-start cursor-pointer"
                  >
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F2540] text-xs font-extrabold text-white">
                      {index + 1}
                    </span>
                    <div>
                      <h3 className="text-sm font-bold text-[#0F2540]">{scene.badge}</h3>
                      <p className="text-[11px] text-slate-500 font-mono">
                        المدة: {scene.durationSec.toFixed(1)} ث · يبدأ عند {formatSec(start)}
                      </p>
                    </div>
                  </button>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {scene.audioBase64 && (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-teal-50 border border-teal-200 px-2 py-1 text-[11px] font-bold text-[#0F766E]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>الصوت جاهز</span>
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={generatingAll || generatingKey !== null || exporting}
                      onClick={() => void handleGenerateSingle(scene)}
                      className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg bg-[#0D9488] px-3 text-[11px] font-bold text-white hover:bg-[#0F766E] disabled:opacity-50 cursor-pointer"
                    >
                      {isGeneratingThis ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Wand2 className="h-3.5 w-3.5" />
                      )}
                      <span>{scene.audioBase64 ? 'إعادة التوليد' : 'توليد الصوت'}</span>
                    </button>
                    {scene.audioBase64 && (
                      <>
                        <button
                          type="button"
                          onClick={() => handlePlaySceneAudio(scene)}
                          className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-[#0F2540] hover:bg-slate-50 cursor-pointer"
                        >
                          {isPlayingThis ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                          <span>{isPlayingThis ? 'إيقاف' : 'سماع'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadSceneWav(scene)}
                          className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          title="تحميل ملف الصوت WAV"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>WAV</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">العنوان الرئيسي</label>
                    <input
                      type="text"
                      value={scene.headline}
                      disabled={exporting}
                      onChange={(e) => handleUpdateScene(scene.key, { headline: e.target.value })}
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 px-3 text-xs font-semibold text-[#0F2540]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">الشارة (Badge)</label>
                    <input
                      type="text"
                      value={scene.badge}
                      disabled={exporting}
                      onChange={(e) => handleUpdateScene(scene.key, { badge: e.target.value })}
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 px-3 text-xs text-[#0F2540]"
                    />
                  </div>
                </div>

                <div className="text-xs">
                  <label className="block font-semibold text-slate-600 mb-1">الوصف المختصر</label>
                  <input
                    type="text"
                    value={scene.subline}
                    disabled={exporting}
                    onChange={(e) => handleUpdateScene(scene.key, { subline: e.target.value })}
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 px-3 text-xs text-slate-700"
                  />
                </div>

                <div className="text-xs">
                  <label className="flex items-center gap-1.5 font-semibold text-[#0F2540] mb-1">
                    <Mic className="h-3.5 w-3.5 text-[#0D9488]" />
                    <span>نص التعليق الصوتي (الذي يُقرأ ويظهر كترجمة أسفل الشاشة)</span>
                  </label>
                  <textarea
                    rows={3}
                    value={scene.voiceScript}
                    disabled={exporting}
                    onChange={(e) => handleUpdateScene(scene.key, { voiceScript: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 p-3 text-xs leading-6 text-[#0F2540]"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
