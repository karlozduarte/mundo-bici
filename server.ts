import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type NpcId = 'sofia' | 'mateo' | 'clara';
type NpcEvent = 'chat';
type NpcAction = 'SEGUIR' | 'DETENERSE' | null;

interface NpcProfile {
  name: string;
  role: string;
  personality: string;
}

const NPC_PROFILES: Record<NpcId, NpcProfile> = {
  sofia: {
    name: 'Sofía',
    role: 'barista de Café Sol',
    personality:
      'Alegre, conversadora, cálida y amante del café y los paseos en bici. Suele saludar con entusiasmo, pero si la chocan se sorprende o se molesta con humor según la velocidad.',
  },
  mateo: {
    name: 'Mateo',
    role: 'carpintero del barrio',
    personality:
      'Tranquilo, directo y un poco gruñón pero de buen corazón. Valora el orden y el límite de 15 km/h en la ciudad; si alguien lo choca o va rápido, se lo dice sin rodeos.',
  },
  clara: {
    name: 'Clara',
    role: 'botánica del Parque del Lago',
    personality:
      'Curiosa, enérgica, observadora y defensora de la naturaleza y la seguridad vial. Habla con entusiasmo de plantas y aves, pero exige cuidado cuando hay peatones cerca.',
  },
};

const ALLOWED_MOODS = new Set([
  'alegre',
  'tranquilo',
  'cansado',
  'apresurado',
  'molesto',
  'sorprendido',
  'curioso',
  'sereno',
]);

interface SanitizedEncounter {
  type: 'approach' | 'collision';
  speedKmh: number;
  secondsAgo: number;
}

interface SanitizedChatTurn {
  role: 'player' | 'npc';
  text: string;
  secondsAgo: number;
}

interface DialogueBody {
  npcId?: unknown;
  event?: unknown;
  energy?: unknown;
  mood?: unknown;
  collisionSpeedKmh?: unknown;
  distanceMeters?: unknown;
  encounters?: unknown;
  chatMemory?: unknown;
  userMessage?: unknown;
  lastPeerInteraction?: unknown;
  isFollowing?: unknown;
}

// Strict server-side global cooldown tracking (6 s) to prevent Gemini rate-limit errors
const GLOBAL_COOLDOWN_MS = 6000;
let lastGlobalCallAt = 0;

function isValidNpcId(value: unknown): value is NpcId {
  return value === 'sofia' || value === 'mateo' || value === 'clara';
}

function clampFiniteNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizeEncounters(raw: unknown): SanitizedEncounter[] {
  if (!Array.isArray(raw)) return [];
  const result: SanitizedEncounter[] = [];
  for (const item of raw.slice(-6)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const type: 'approach' | 'collision' | null =
      rec.type === 'approach' || rec.type === 'collision' ? rec.type : null;
    if (!type) continue;
    result.push({
      type,
      speedKmh: Math.round(clampFiniteNumber(rec.speedKmh, 0, 80, 0)),
      secondsAgo: Math.round(clampFiniteNumber(rec.secondsAgo, 0, 36000, 0)),
    });
  }
  return result;
}

function sanitizeChatMemory(raw: unknown): SanitizedChatTurn[] {
  if (!Array.isArray(raw)) return [];
  const result: SanitizedChatTurn[] = [];
  for (const item of raw.slice(-10)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const role: 'player' | 'npc' | null =
      rec.role === 'player' || rec.role === 'npc' ? rec.role : null;
    if (!role) continue;
    const text = sanitizeText(rec.text, 220);
    if (!text) continue;
    result.push({
      role,
      text,
      secondsAgo: Math.round(clampFiniteNumber(rec.secondsAgo, 0, 36000, 0)),
    });
  }
  return result;
}

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) return null;
  return new GoogleGenAI({
    apiKey: apiKey.trim(),
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function extractApiError(err: unknown): {
  status: number;
  code: string;
  message: string;
  quotaWindow?: 'minute' | 'day' | 'unknown';
} {
  const msg = err instanceof Error ? err.message : String(err ?? 'Error desconocido');
  if (/API_KEY_INVALID|invalid api key/i.test(msg)) {
    return { status: 400, code: 'API_KEY_INVALID', message: 'La clave de Gemini no es válida.' };
  }
  if (/PERMISSION_DENIED|403/i.test(msg)) {
    return { status: 403, code: 'PERMISSION_DENIED', message: 'Sin permiso para usar Gemini API.' };
  }
  if (/RESOURCE_EXHAUSTED|429|quota|rate\s*limit/i.test(msg)) {
    if (/per\s*day|daily|rpd|requestsperday|tokensperday|\bday\b/i.test(msg)) {
      return {
        status: 429,
        code: 'RESOURCE_EXHAUSTED',
        quotaWindow: 'day',
        message: 'Límite de cuota por día alcanzado (429).',
      };
    }
    if (/per\s*minute|rpm|tpm|requestsperminute|tokensperminute|\bminute\b/i.test(msg)) {
      return {
        status: 429,
        code: 'RESOURCE_EXHAUSTED',
        quotaWindow: 'minute',
        message: 'Límite de cuota por minuto alcanzado (429).',
      };
    }
    return {
      status: 429,
      code: 'RESOURCE_EXHAUSTED',
      quotaWindow: 'unknown',
      message: 'Límite de cuota alcanzado (429).',
    };
  }
  return { status: 502, code: 'UPSTREAM_ERROR', message: 'No se pudo generar el diálogo ahora.' };
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '16kb' }));

  app.post('/api/npc/dialogue', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as DialogueBody;

    if (!isValidNpcId(body.npcId)) {
      res.status(400).json({ error: 'Habitante inválido.' });
      return;
    }

    const event: NpcEvent | null = body.event === 'chat' ? 'chat' : null;
    if (!event) {
      res.status(400).json({ error: 'Evento inválido. Solo se admite chat.' });
      return;
    }

    const userMessage = sanitizeText(body.userMessage, 240);
    if (!userMessage) {
      res.status(400).json({ error: 'Escribe un mensaje antes de enviar.' });
      return;
    }

    const now = Date.now();
    const elapsedMs = now - lastGlobalCallAt;
    if (elapsedMs < GLOBAL_COOLDOWN_MS) {
      const waitSec = Math.max(1, Math.ceil((GLOBAL_COOLDOWN_MS - elapsedMs) / 1000));
      res.status(429).json({
        error: `Espera ${waitSec} s (límite por minuto).`,
        code: 'COOLDOWN',
        quotaWindow: 'cooldown',
        retryAfterMs: GLOBAL_COOLDOWN_MS - elapsedMs,
      });
      return;
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Falta configurar GEMINI_API_KEY en el servidor.',
        code: 'MISSING_API_KEY',
      });
      return;
    }

    const profile = NPC_PROFILES[body.npcId];
    const energy = Math.round(clampFiniteNumber(body.energy, 0, 100, 70));
    const moodCandidate = sanitizeText(body.mood, 24).toLowerCase();
    const mood = ALLOWED_MOODS.has(moodCandidate) ? moodCandidate : 'tranquilo';
    const collisionSpeedKmh = Math.round(clampFiniteNumber(body.collisionSpeedKmh, 0, 80, 0));
    const distanceMeters = clampFiniteNumber(body.distanceMeters, 0, 30, 3).toFixed(1);
    const encounters = sanitizeEncounters(body.encounters);
    const chatMemory = sanitizeChatMemory(body.chatMemory);
    const lastPeerInteraction = sanitizeText(body.lastPeerInteraction, 140);
    const isFollowing = body.isFollowing === true;

    // Record cooldown timestamp before calling upstream to prevent parallel bursts
    lastGlobalCallAt = now;
    void distanceMeters;

    const historyText =
      encounters.length === 0
        ? 'No ha habido acercamientos ni choques previos hoy.'
        : encounters
            .map((enc) => {
              const when = enc.secondsAgo < 60 ? `hace ${enc.secondsAgo} s` : `hace ${Math.round(enc.secondsAgo / 60)} min`;
              return enc.type === 'collision'
                ? `Chocó contigo (${enc.speedKmh} km/h) ${when}`
                : `Se acercó en bici (${enc.speedKmh} km/h) ${when}`;
            })
            .join('; ');

    const chatText =
      chatMemory.length === 0
        ? 'Aún no han conversado directamente hoy.'
        : chatMemory
            .map((turn) => `${turn.role === 'player' ? 'Ciclista' : profile.name}: ${turn.text}`)
            .join(' | ');

    const eventSummary = `EVENTO ACTUAL: El ciclista te habló directamente y dijo: "${userMessage}".`;
    void collisionSpeedKmh;

    const peerLine = lastPeerInteraction
      ? `Interacción reciente con otro vecino: ${lastPeerInteraction}.`
      : '';

    const systemInstruction = [
      `Eres ${profile.name}, ${profile.role} en el vecindario soleado Barrio del Sol.`,
      `Personalidad: ${profile.personality}`,
      'Responde siempre en español natural como diálogo hablado en primera persona.',
      'Reglas estrictas: responde directamente al mensaje del ciclista en 1 o 2 frases breves (máximo 28 palabras en total). Sin comillas envolventes, sin asteriscos, sin emojis y sin acotaciones de acción en el texto hablado.',
      'Mantén coherencia con tu energía, tu estado de ánimo actual, la conversación previa, los encuentros y cualquier choque reciente con el ciclista.',
      'ACCIONES FÍSICAS OPCIONALES: Solo al final de tu respuesta, puedes añadir UNA de estas etiquetas exactas si corresponde:',
      '- Si el ciclista te pide acercarte, venir hacia él o seguirlo (ej. "ven hacia mí", "sígueme", "acércate") y según tu personalidad, energía, humor y choques recientes aceptas ir, termina con [ACCION:SEGUIR].',
      '- Si estás muy molesto (por ejemplo porque te chocó) o muy cansado, puedes negarte a acercarte o dejar de seguirlo: dilo con naturalidad y NO pongas [ACCION:SEGUIR] (usa [ACCION:DETENERSE] si estabas siguiéndolo).',
      '- Si el ciclista te pide detenerte, quedarte ahí o volver a tu paseo (ej. "detente", "para", "ya no me sigas", "vuelve a caminar"), termina con [ACCION:DETENERSE].',
      '- Si el mensaje no pide moverte ni cambiar tu estado, no añadas ninguna etiqueta.',
    ].join(' ');

    const userPrompt = [
      eventSummary,
      `Estado interno actual: energía ${energy}/100, estado de ánimo ${mood}, siguiendo al ciclista: ${isFollowing ? 'sí' : 'no'}.`,
      `Historial de encuentros y choques previos: ${historyText}.`,
      `Memoria de conversación previa con el ciclista: ${chatText}.`,
      peerLine,
      'Escribe lo que dices en este instante (y al final, solo si aplica, [ACCION:SEGUIR] o [ACCION:DETENERSE]):',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        system_instruction: systemInstruction,
        input: userPrompt,
        generation_config: {
          thinking_level: 'minimal',
        },
        store: false,
      });

      const rawText = interaction.output_text ?? '';
      const actionMatch = rawText.match(/\[\s*ACCION\s*:\s*(SEGUIR|DETENERSE)\s*\]/i);
      const action: NpcAction = actionMatch
        ? (actionMatch[1].toUpperCase() as 'SEGUIR' | 'DETENERSE')
        : null;

      const cleaned = rawText
        .replace(/\[\s*ACCION\s*:[^\]]*\]/gi, '')
        .replace(/^["'«»“”]+|["'«»“”]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 220);

      if (!cleaned) {
        res.status(502).json({
          error: 'Gemini devolvió una respuesta vacía.',
          code: 'EMPTY_RESPONSE',
        });
        return;
      }

      res.json({ line: cleaned, action });
    } catch (err) {
      const info = extractApiError(err);
      res.status(info.status).json({
        error: info.message,
        code: info.code,
        quotaWindow: info.quotaWindow,
      });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Barrio del Sol server listening on http://localhost:${port}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
