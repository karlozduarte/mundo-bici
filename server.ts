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
type NpcAction = 'SEGUIR' | 'DETENERSE' | 'SUBIR' | 'BAJAR' | null;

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
  isRidingBike?: unknown;
  bikeSpeedKmh?: unknown;
  bikeOccupiedBy?: unknown;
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
    const isRidingBike = body.isRidingBike === true;
    const bikeSpeedKmh = Math.round(clampFiniteNumber(body.bikeSpeedKmh, 0, 80, 0));
    const bikeOccupiedBy = sanitizeText(body.bikeOccupiedBy, 32);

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
      'En el campo "reply" escribe 1 o 2 frases breves (máximo 28 palabras en total), sin comillas envolventes, sin asteriscos, sin emojis y sin acotaciones ni etiquetas.',
      'Mantén coherencia estricta entre lo que dices en "reply" y los campos "acepta" y "action":',
      '- Si el ciclista te pide acercarte, venir hacia él o seguirlo: si aceptas, pon acepta=true y action="SEGUIR". Si te niegas (por ejemplo por mal humor, choque reciente o cansancio), pon acepta=false y action="NINGUNA".',
      '- Si te pide detenerte, quedarte ahí o volver a caminar: pon acepta=true y action="DETENERSE".',
      '- Si te pide subirte a la bicicleta ("súbete", "sube", "monta conmigo"):',
      '  * Si ya estás subido en la bicicleta, o si otro vecino ocupa el asiento trasero, o si estás molesto/sorprendido por un choque reciente o prefieres no subirte según tu humor y personalidad: di que no con naturalidad en "reply", pon acepta=false y action="NINGUNA".',
      '  * SOLO si en "reply" aceptas claramente subirte ahora mismo (y estás a pie y el asiento está libre), pon acepta=true y action="SUBIR".',
      '- Si te pide bajarte de la bicicleta ("bájate", "baja", "déjame aquí"):',
      '  * Si la bicicleta está en movimiento (velocidad >= 2 km/h), pídele detenerla primero en "reply", pon acepta=false y action="NINGUNA".',
      '  * Si estás subido y la bicicleta está detenida (velocidad < 2 km/h), acepta bajarte en "reply", pon acepta=true y action="BAJAR".',
      '- Si el mensaje no pide ninguna acción física (solo conversación), pon acepta=false y action="NINGUNA".',
      'REGLA CRÍTICA: si en "reply" dices "no", te niegas o dudas, "acepta" DEBE ser false y "action" DEBE ser "NINGUNA".',
    ].join(' ');

    const bikeStatus = isRidingBike
      ? 'subido en la bicicleta con el ciclista'
      : bikeOccupiedBy
        ? `a pie (el asiento trasero ya lo ocupa ${bikeOccupiedBy})`
        : 'a pie';

    const userPrompt = [
      eventSummary,
      `Estado interno actual: energía ${energy}/100, estado de ánimo ${mood}, siguiendo al ciclista: ${isFollowing ? 'sí' : 'no'}, posición: ${bikeStatus}, velocidad actual de la bici: ${bikeSpeedKmh} km/h.`,
      `Historial de encuentros y choques previos: ${historyText}.`,
      `Memoria de conversación previa con el ciclista: ${chatText}.`,
      peerLine,
      'Devuelve el JSON con "reply", "acepta" y "action".',
    ]
      .filter(Boolean)
      .join('\n');

    const safeNoPrefix = /^no\s+(hay\s+problema|te\s+preocupes|pasa\s+nada|faltaba\s+más|dudes|lo\s+pienses)\b/i;
    const refusalPatterns = [
      /\bno\s+(quiero|puedo|pienso|voy|me\s+subo|me\s+subiría|me\s+atrevo|me\s+siento|tengo\s+ganas|creo|me\s+apetece|me\s+bajo|me\s+acerco|te\s+sigo|gracias|estoy\s+de\s+humor|estoy\s+list[oa])\b/i,
      /\b(ni\s+loc[oa]|ni\s+hablar|ni\s+en\s+sueños|de\s+ninguna\s+manera|mejor\s+no|prefiero\s+(no|caminar|quedarme|ir\s+a\s+pie)|ahora\s+no|hoy\s+no|por\s+ahora\s+no|otro\s+día|otro\s+momento|en\s+otro\s+momento|paso\b|olvídalo|olvidalo|déjame\s+en\s+paz|dejame\s+en\s+paz|no\s+confío|no\s+confio|nunca\s+me\s+subiría|con\s+ese\s+golpe|todavía\s+me\s+duele|detén\s+la\s+bici|para\s+la\s+bici|frena\s+primero|primero\s+frena|primero\s+detente|está\s+en\s+marcha|va\s+en\s+movimiento)\b/i,
      /^(no[,.\s!]|nop\b|nah\b|jamás\b|jamas\b|nunca\b)/i,
    ];
    const expressesRefusal = (text: string): boolean => {
      const t = text.trim();
      if (!t || safeNoPrefix.test(t)) return false;
      return refusalPatterns.some((re) => re.test(t));
    };

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        system_instruction: systemInstruction,
        input: userPrompt,
        generation_config: {
          thinking_level: 'minimal',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              reply: {
                type: 'string',
                description: 'Diálogo hablado en primera persona en español (máx 28 palabras).',
              },
              acepta: {
                type: 'boolean',
                description: 'true solo si en reply aceptas ejecutar una acción física; false si te niegas o no hay orden.',
              },
              action: {
                type: 'string',
                enum: ['NINGUNA', 'SEGUIR', 'DETENERSE', 'SUBIR', 'BAJAR'],
                description: 'Acción coherente con reply. Si acepta es false, debe ser NINGUNA.',
              },
            },
            required: ['reply', 'acepta', 'action'],
          },
        },
        store: false,
      });

      const rawText = (interaction.output_text ?? '').trim();
      let replyRaw = '';
      let acepta = false;
      let rawAction = 'NINGUNA';

      try {
        const parsed = JSON.parse(rawText) as {
          reply?: unknown;
          acepta?: unknown;
          action?: unknown;
        };
        replyRaw = typeof parsed.reply === 'string' ? parsed.reply : '';
        acepta = parsed.acepta === true;
        rawAction = typeof parsed.action === 'string' ? parsed.action.toUpperCase().trim() : 'NINGUNA';
      } catch {
        // Fallback if upstream ever returned plain text instead of strict JSON
        const inlineMatch = rawText.match(/\[\s*ACCION\s*:\s*(SEGUIR|DETENERSE|SUBIR|BAJAR)\s*\]/i);
        replyRaw = rawText;
        rawAction = inlineMatch ? inlineMatch[1].toUpperCase() : 'NINGUNA';
        acepta = Boolean(inlineMatch);
      }

      const cleaned = replyRaw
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

      let action: NpcAction =
        acepta &&
        (rawAction === 'SEGUIR' ||
          rawAction === 'DETENERSE' ||
          rawAction === 'SUBIR' ||
          rawAction === 'BAJAR')
          ? rawAction
          : null;

      // Cross-check action against actual spoken reply and physical constraints
      if (action === 'SUBIR') {
        if (isRidingBike || Boolean(bikeOccupiedBy) || mood === 'molesto' || expressesRefusal(cleaned)) {
          action = null;
        }
      } else if (action === 'SEGUIR') {
        if (isRidingBike || expressesRefusal(cleaned)) {
          action = null;
        }
      } else if (action === 'BAJAR') {
        if (!isRidingBike || bikeSpeedKmh >= 2 || expressesRefusal(cleaned)) {
          action = null;
        }
      } else if (action === 'DETENERSE') {
        if (isRidingBike) {
          action = null;
        }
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
