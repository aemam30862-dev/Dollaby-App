import { spawn } from 'child_process';
import { randomUUID } from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { GoogleGenAI } from '@google/genai';

export const ALLOWED_TTS_VOICES = ['Charon', 'Fenrir', 'Puck', 'Kore', 'Zephyr'] as const;
export type PromoVoiceName = (typeof ALLOWED_TTS_VOICES)[number];

export const PROMO_STYLE_PRESETS: Record<string, string> = {
  egyptian_marketing:
    'Warm, energetic, trustworthy Egyptian Arabic commercial voiceover. Natural Egyptian pronunciation, clear diction, enthusiastic and professional pace suitable for a modern mobile app ad.',
  modern_standard:
    'Clear, authoritative, polished Modern Standard Arabic commercial announcer voice. Warm, crisp articulation, confident corporate promotional pacing.',
};

// Dedicated v1beta client for Gemini 3.8 TTS as required by the @google/genai SDK
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export async function generatePromoVoiceover(params: {
  text: string;
  voice: PromoVoiceName;
  styleKey: string;
}): Promise<{ mimeType: string; audioBase64: string }> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('مفتاح خدمة الصوت غير مهيأ على الخادم حالياً.');
  }

  const stylePrompt =
    PROMO_STYLE_PRESETS[params.styleKey] ?? PROMO_STYLE_PRESETS.egyptian_marketing;

  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.8-flash-lite-tts',
    input: [
      {
        type: 'text',
        text: params.text,
        annotations: [
          {
            type: 'speech_metadata',
            style: stylePrompt,
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          language: 'ar-EG',
          voice: params.voice,
        },
      ],
    },
    store: false,
  });

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('لم يُرجع نموذج الصوت أي ملف صوتي. جرّب صياغة أخرى أو أعد المحاولة.');
  }

  return {
    mimeType: audio.mime_type || 'audio/wav',
    audioBase64: audio.data,
  };
}

export async function convertWebmToMp4(inputBuffer: Buffer): Promise<Buffer> {
  if (!inputBuffer || inputBuffer.length < 100) {
    throw new Error('ملف الفيديو المرسل فارغ أو غير صالح.');
  }
  const id = randomUUID();
  const tmpDir = os.tmpdir();
  const inPath = path.join(tmpDir, `dolaby-promo-in-${id}.webm`);
  const outPath = path.join(tmpDir, `dolaby-promo-out-${id}.mp4`);

  try {
    await fs.writeFile(inPath, inputBuffer);

    await new Promise<void>((resolve, reject) => {
      const args = [
        '-y',
        '-i',
        inPath,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '22',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '160k',
        '-ar',
        '44100',
        '-movflags',
        '+faststart',
        outPath,
      ];

      const proc = spawn('ffmpeg', args, {
        shell: false,
        stdio: ['ignore', 'ignore', 'pipe'],
      });

      let stderr = '';
      proc.stderr.on('data', (chunk: Buffer) => {
        if (stderr.length < 4000) stderr += chunk.toString('utf8');
      });

      const killTimer = setTimeout(() => {
        proc.kill('SIGKILL');
        reject(new Error('استغرق تحويل الفيديو وقتاً أطول من المسموح.'));
      }, 90_000);

      proc.on('error', (err) => {
        clearTimeout(killTimer);
        reject(new Error(`تعذر تشغيل محول الفيديو: ${err.message}`));
      });

      proc.on('close', (code) => {
        clearTimeout(killTimer);
        if (code === 0) {
          resolve();
        } else {
          console.error('ffmpeg error:', stderr);
          reject(new Error('تعذر تحويل الفيديو إلى صيغة MP4.'));
        }
      });
    });

    return await fs.readFile(outPath);
  } finally {
    await Promise.allSettled([
      fs.unlink(inPath).catch(() => {}),
      fs.unlink(outPath).catch(() => {}),
    ]);
  }
}
