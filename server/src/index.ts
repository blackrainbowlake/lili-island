import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  AccessoryId,
  AiGenerateRequest,
  AnswerSubmitRequest,
  DecorId,
  GameBootstrapResponse,
  ImportQuestionsRequest,
  ParentSettings,
  QuestionItem,
  QuestionSource,
  ShopCatalogItem,
  SnackId,
  Stage,
  Subject,
} from '../../shared/types.js';
import {
  HttpError,
  PurrDb,
  isStage,
  isSubject,
  resolveDefaultDbPath,
} from './db.js';
import {
  buildDemoExternalFeed,
  buildTodayGoalText,
  generateAiQuestions,
  getImportTemplate,
  importQuestions,
  selectNextQuestion,
  syncExternalSource,
} from './providers.js';
import { SHOP_CATALOG } from './shop.js';
import {
  DEFAULT_NEURAL_VOICE_EN,
  DEFAULT_NEURAL_VOICE_ZH,
  NEURAL_VOICE_CATALOG,
  synthesizeNeuralSpeech,
} from './neural-tts.js';

/** createApp 的返回值：Express 应用 + 数据库句柄，便于测试直接操作与关闭。 */
export interface PurrApp {
  app: Express;
  db: PurrDb;
  close: () => void;
}

function readString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function readParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function readSubject(value: unknown): Subject | null {
  return isSubject(value) ? value : null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

/**
 * 创建 Express 应用（不监听端口）。
 * `index.ts` 与 `test-api.ts` 共用同一份路由实现。
 * 返回 `{ app, db, close }`，方便测试直接操作数据库并在结束后关闭。
 */
export function createApp(dbPath?: string): PurrApp {
  const db = new PurrDb(dbPath ?? process.env.PURR_DB_PATH ?? resolveDefaultDbPath());
  const app = express();

  // 自定义小狸 GLB 模型与 SQLite 数据库放在同一目录，确保开发库和测试临时库完全隔离。
  const resolvedDbPath = path.resolve(db.filePath);
  const customCatModelPath = path.join(path.dirname(resolvedDbPath), 'custom_tabby_cat.glb');
  const MAX_CUSTOM_MODEL_BYTES = 25 * 1024 * 1024;

  interface CustomCatModelStatus {
    exists: boolean;
    sizeBytes: number;
    updatedAt: string | null;
  }

  const readCustomCatModelStatus = (): CustomCatModelStatus => {
    try {
      const stat = fs.statSync(customCatModelPath);
      if (!stat.isFile()) {
        return { exists: false, sizeBytes: 0, updatedAt: null };
      }
      return {
        exists: true,
        sizeBytes: stat.size,
        updatedAt: stat.mtime.toISOString(),
      };
    } catch {
      return { exists: false, sizeBytes: 0, updatedAt: null };
    }
  };

  app.use(cors());
  app.use(express.json({ limit: '35mb' }));

  /* ------------------------------ 健康检查 ------------------------------ */

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, name: '小狸的呼噜岛', db: 'sqlite' });
  });

  /* ------------------------------ 儿童游戏端 ---------------------------- */

  app.get('/api/game/bootstrap', (_req: Request, res: Response) => {
    const pet = db.getPet();
    const body: GameBootstrapResponse = {
      pet,
      settings: db.getPublicSettings(),
      dailyProgress: db.getAllDailyProgress(),
      shopCatalog: SHOP_CATALOG as ShopCatalogItem[],
      todayGoalText: buildTodayGoalText(db),
    };
    res.json(body);
  });

  app.get('/api/game/next-question', (req: Request, res: Response) => {
    const subject = readSubject(req.query.subject);
    if (!subject) throw new HttpError(400, 'subject 必须是 math / chinese / english');
    const modeRaw = readString(req.query.mode, 'normal');
    const mode = modeRaw === 'review' ? 'review' : 'normal';
    res.json(selectNextQuestion(db, subject, { mode }));
  });

  app.post('/api/game/answer', (req: Request, res: Response) => {
    const body = asRecord(req.body);
    const questionId = readString(body.questionId);
    const selectedOptionId = readString(body.selectedOptionId);
    if (!questionId) throw new HttpError(400, '缺少 questionId');
    if (!selectedOptionId) throw new HttpError(400, '缺少 selectedOptionId');
    const request: AnswerSubmitRequest = {
      questionId,
      selectedOptionId,
      attemptNumber: Math.max(1, Math.round(Number(body.attemptNumber) || 1)),
      isReviewMistake: Boolean(body.isReviewMistake),
    };
    const outcome = db.applyAnswer(request);
    res.json(outcome.response);
  });

  app.post('/api/game/pet/interact', (req: Request, res: Response) => {
    const body = asRecord(req.body);
    const action = readString(body.action);
    if (!['pet', 'feather_wand', 'yarn_ball', 'feed'].includes(action)) {
      throw new HttpError(400, 'action 必须是 pet / feather_wand / yarn_ball / feed');
    }
    const snackId = readString(body.snackId) as SnackId | '';
    res.json(
      db.interactPet(
        action as 'pet' | 'feather_wand' | 'yarn_ball' | 'feed',
        snackId ? snackId : undefined,
      ),
    );
  });

  app.post('/api/game/shop/buy', (req: Request, res: Response) => {
    const body = asRecord(req.body);
    const itemId = readString(body.itemId);
    if (!itemId) throw new HttpError(400, '缺少 itemId');
    const result = db.buyItem(itemId);
    res.json({ pet: result.pet, message: result.message });
  });

  app.post('/api/game/pet/equip', (req: Request, res: Response) => {
    const body = asRecord(req.body);
    const accessoryId = readString(body.accessoryId) as AccessoryId | '';
    if (!accessoryId) throw new HttpError(400, '缺少 accessoryId');
    res.json({ pet: db.equipAccessory(accessoryId) });
  });

  app.post('/api/game/island/toggle-decor', (req: Request, res: Response) => {
    const body = asRecord(req.body);
    const decorId = readString(body.decorId) as DecorId | '';
    if (!decorId) throw new HttpError(400, '缺少 decorId');
    res.json({ pet: db.toggleDecor(decorId) });
  });

  app.post('/api/game/arcade/claim-chest', (req: Request, res: Response) => {
    const body = asRecord(req.body);
    const gameId = readString(body.gameId);
    const subject = readSubject(body.subject);
    if (!gameId) throw new HttpError(400, '缺少 gameId');
    if (!subject) throw new HttpError(400, 'subject 必须是 math / chinese / english');
    const score = typeof body.score === 'number' ? body.score : undefined;
    const perfectStreak = typeof body.perfectStreak === 'number' ? body.perfectStreak : undefined;
    res.json(
      db.claimArcadeChest({
        gameId: gameId as 'fishing' | 'lilypad_bridge' | 'snack_merge' | 'fish_defense',
        subject,
        score,
        perfectStreak,
      }),
    );
  });

  app.post('/api/game/pet/companion', (req: Request, res: Response) => {
    const body = asRecord(req.body);
    const raw = body.companionId;
    if (raw === null || raw === '') {
      res.json({ pet: db.selectCompanion(null) });
      return;
    }
    const companionId = readString(raw);
    res.json({
      pet: db.selectCompanion(
        companionId as 'crab_buddy' | 'seagull_buddy' | 'turtle_buddy' | 'starfish_buddy',
      ),
    });
  });

  /* -------------------------------- TTS -------------------------------- */

  app.get('/api/tts/voices', (_req: Request, res: Response) => {
    res.json({
      defaultZh: DEFAULT_NEURAL_VOICE_ZH,
      defaultEn: DEFAULT_NEURAL_VOICE_EN,
      voices: NEURAL_VOICE_CATALOG,
    });
  });

  app.post('/api/tts/neural', async (req: Request, res: Response) => {
    try {
      const body = asRecord(req.body);
      const text = readString(body.text).trim();
      const lang = readString(body.lang) === 'en-US' ? 'en-US' : 'zh-CN';
      const voice = readString(body.voice).trim() || undefined;
      const rawRate = Number(body.rate);
      const rate = Number.isFinite(rawRate) ? rawRate : 0.95;
      if (!text) {
        res.status(400).json({ error: '缺少要朗读的 text' });
        return;
      }

      const buffer = await synthesizeNeuralSpeech({ text, lang, voice, rate });
      if (!buffer.length) {
        res.status(503).json({ fallback: 'browser', message: '神经网络语音暂时不可用，已切换浏览器语音' });
        return;
      }
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(buffer);
    } catch {
      res.status(503).json({ fallback: 'browser', message: '神经网络语音暂时不可用，已切换浏览器语音' });
    }
  });

  app.post('/api/tts/speak', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = asRecord(req.body);
      const text = readString(body.text).trim();
      const lang = readString(body.lang) === 'en-US' ? 'en-US' : 'zh-CN';
      if (!text) throw new HttpError(400, '缺少要朗读的 text');

      const settings = db.getSettings();
      const ttsConfig = settings.aiTtsConfig;
      const browserFallback = () =>
        res.status(501).json({ fallback: 'browser', message: '未配置云端 TTS，使用浏览器语音' });

      if (settings.ttsMode !== 'ai_tts' || !ttsConfig.apiKey.trim()) {
        browserFallback();
        return;
      }

      const baseUrl = (ttsConfig.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
      const voice = lang === 'en-US' ? ttsConfig.voiceEn || 'alloy' : ttsConfig.voiceZh || 'alloy';
      const upstream = await fetch(`${baseUrl}/audio/speech`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ttsConfig.apiKey}`,
        },
        body: JSON.stringify({
          model: ttsConfig.model || 'tts-1',
          voice,
          input: text,
          response_format: 'mp3',
        }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!upstream.ok) {
        browserFallback();
        return;
      }
      const buffer = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Cache-Control', 'no-store');
      res.send(buffer);
    } catch (error) {
      next(error);
    }
  });

  /* ------------------------------ 家长后台 ------------------------------ */

  app.post('/api/admin/verify-gate', (req: Request, res: Response) => {
    const body = asRecord(req.body);
    const pin = readString(body.pin).trim();
    if (!pin) {
      res.json({ ok: false, message: '请输入家长密码' });
      return;
    }
    if (db.verifyPin(pin)) {
      res.json({ ok: true });
      return;
    }
    res.json({ ok: false, message: '密码不对，请再试一次' });
  });

  app.get('/api/admin/settings', (_req: Request, res: Response) => {
    res.json({ ...db.getSettings(), catName: db.getPet().catName });
  });

  app.put('/api/admin/settings', (req: Request, res: Response) => {
    const body = asRecord(req.body);
    const patch: Partial<ParentSettings> = {};
    const allowedKeys: Array<keyof ParentSettings> = [
      'pinCode',
      'dailyLimits',
      'activeStages',
      'adaptiveDifficulty',
      'ttsMode',
      'ttsRate',
      'aiTtsConfig',
      'gradeProfile',
    ];
    for (const key of allowedKeys) {
      if (body[key] !== undefined) {
        (patch as unknown as Record<string, unknown>)[key] = body[key];
      }
    }
    if (patch.activeStages) {
      const stages = asRecord(patch.activeStages);
      for (const [subject, value] of Object.entries(stages)) {
        if (!isStage(value)) {
          throw new HttpError(400, `activeStages.${subject} 必须是 1-4`);
        }
      }
    }
    if (patch.ttsRate !== undefined) {
      const rate = Number(patch.ttsRate);
      if (!Number.isFinite(rate) || rate < 0.6 || rate > 1.3) {
        throw new HttpError(400, 'ttsRate 需要在 0.6 到 1.3 之间');
      }
    }
    db.updateSettings(patch);

    const catName = readString(body.catName).trim();
    if (catName) {
      db.updatePet((pet) => {
        pet.catName = catName.slice(0, 20);
      });
    }
    res.json({ ...db.getSettings(), catName: db.getPet().catName });
  });

  app.get('/api/admin/stats', (_req: Request, res: Response) => {
    res.json(db.getStats());
  });

  app.post('/api/admin/mistakes/:id/master', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) throw new HttpError(400, '错题 id 不合法');
    const body = asRecord(req.body);
    db.setMistakeMasteredById(id, Boolean(body.mastered));
    res.json({ ok: true });
  });

  app.get('/api/admin/sources', (_req: Request, res: Response) => {
    res.json(db.listSources());
  });

  app.post('/api/admin/sources', (req: Request, res: Response) => {
    res
      .status(201)
      .json(db.createSource(asRecord(req.body) as unknown as Partial<QuestionSource>));
  });

  app.put('/api/admin/sources/:id', (req: Request, res: Response) => {
    res.json(
      db.updateSource(readParam(req.params.id), asRecord(req.body) as unknown as Partial<QuestionSource>),
    );
  });

  app.delete('/api/admin/sources/:id', (req: Request, res: Response) => {
    db.deleteSource(readParam(req.params.id));
    res.json({ ok: true });
  });

  app.get('/api/admin/questions', (req: Request, res: Response) => {
    res.json(
      db.listQuestions({
        subject: readString(req.query.subject),
        stage: readString(req.query.stage),
        sourceId: readString(req.query.sourceId),
        search: readString(req.query.search),
        approved: readString(req.query.approved),
        limit: Number(readString(req.query.limit, '100')) || 100,
      }),
    );
  });

  app.post('/api/admin/questions', (req: Request, res: Response) => {
    const body = asRecord(req.body);
    res.status(201).json(db.createQuestion(body as unknown as Partial<QuestionItem>));
  });

  app.put('/api/admin/questions/:id', (req: Request, res: Response) => {
    res.json(
      db.updateQuestion(readParam(req.params.id), asRecord(req.body) as unknown as Partial<QuestionItem>),
    );
  });

  app.delete('/api/admin/questions/:id', (req: Request, res: Response) => {
    db.deleteQuestion(readParam(req.params.id));
    res.json({ ok: true });
  });

  app.post('/api/admin/questions/import', (req: Request, res: Response) => {
    const body = asRecord(req.body);
    const format = readString(body.format) === 'csv' ? 'csv' : 'json';
    const payload = readString(body.payload);
    const sourceId = readString(body.sourceId);
    const request: ImportQuestionsRequest = { format, payload, sourceId };
    res.json(importQuestions(db, request.payload, request.format, request.sourceId));
  });

  app.get('/api/admin/questions/template', (req: Request, res: Response) => {
    const format = readString(req.query.format) === 'csv' ? 'csv' : 'json';
    const template = getImportTemplate(format);
    res.setHeader('Content-Type', template.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${template.filename}"`);
    res.send(template.body);
  });

  app.post('/api/admin/sources/:id/ai-generate', async (req: Request, res: Response, next: NextFunction) => {    try {
      const body = asRecord(req.body);
      const sourceId = readParam(req.params.id);
      const request: AiGenerateRequest = {
        sourceId,
        subject: (readSubject(body.subject) ?? 'math') as Subject,
        stage: (isStage(body.stage) ? body.stage : 2) as Stage,
        count: Math.max(1, Math.min(20, Number(body.count) || 3)),
        focusWeakPoints: Boolean(body.focusWeakPoints),
        topicHint: readString(body.topicHint),
        saveDirectly: Boolean(body.saveDirectly),
      };
      res.json(await generateAiQuestions(db, sourceId, request));
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/admin/sources/:id/sync-external', async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json(await syncExternalSource(db, readParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/demo-external-feed', (_req: Request, res: Response) => {
    res.json(buildDemoExternalFeed());
  });

  /* --------------------- 自定义小狸 3D GLB 模型 --------------------- */

  app.get('/api/custom-model/tabby_cat.glb', (_req: Request, res: Response) => {
    let buffer: Buffer;
    try {
      buffer = fs.readFileSync(customCatModelPath);
    } catch {
      res.status(404).json({ error: 'not_found' });
      return;
    }
    res.setHeader('Content-Type', 'model/gltf-binary');
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  });

  app.get('/api/admin/custom-cat-model', (_req: Request, res: Response) => {
    res.json(readCustomCatModelStatus());
  });

  app.post('/api/admin/custom-cat-model', (req: Request, res: Response) => {
    const body = asRecord(req.body);
    const dataBase64 = readString(body.dataBase64).trim();
    if (!dataBase64) throw new HttpError(400, '缺少模型文件内容 dataBase64');
    const buf = Buffer.from(dataBase64, 'base64');
    if (buf.length <= 12) {
      throw new HttpError(400, '模型文件内容过短，不是有效的 .glb 文件');
    }
    if (buf.length > MAX_CUSTOM_MODEL_BYTES) {
      throw new HttpError(400, '模型文件超过 25MB 上限，请压缩后再上传');
    }
    if (buf.subarray(0, 4).toString('ascii') !== 'glTF') {
      throw new HttpError(400, '文件不是有效的 .glb 二进制 3D 模型（缺少 glTF 文件头）');
    }
    fs.mkdirSync(path.dirname(customCatModelPath), { recursive: true });
    const tempPath = `${customCatModelPath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tempPath, buf);
    fs.renameSync(tempPath, customCatModelPath);
    res.json(readCustomCatModelStatus());
  });

  app.delete('/api/admin/custom-cat-model', (_req: Request, res: Response) => {
    try {
      if (fs.existsSync(customCatModelPath)) fs.unlinkSync(customCatModelPath);
    } catch {
      /* 文件已不存在或暂时被占用时仍返回当前状态 */
    }
    res.json(readCustomCatModelStatus());
  });

  /* ------------------------------- 404 / 错误 --------------------------- */

  app.use((req: Request, res: Response) => {
    res.status(404).json({ error: 'not_found', message: `找不到接口 ${req.method} ${req.path}` });
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof HttpError) {
      res.status(error.status).json({ error: 'request_failed', message: error.message });
      return;
    }
    if (error instanceof SyntaxError) {
      res.status(400).json({ error: 'invalid_json', message: '请求体不是合法的 JSON' });
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    console.error('[purr-island] 未处理的错误:', error);
    res.status(500).json({ error: 'internal_error', message });
  });

  return { app, db, close: () => db.close() };
}

/* ------------------------------------------------------------------ */
/* 仅在作为入口直接执行时才 listen                                      */
/* ------------------------------------------------------------------ */

const isEntrypoint = (() => {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return path.resolve(entry) === path.resolve(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isEntrypoint) {
  const port = Number(process.env.PORT) || 3001;
  const host = '0.0.0.0';
  const { app, db } = createApp(process.env.PURR_DB_PATH);
  const server = app.listen(port, host, () => {
    console.log(`🐾 小狸的呼噜岛服务器已启动：http://${host}:${port}`);
    console.log(`   数据库：${db.filePath}`);
  });
  const shutdown = (signal: string) => {
    console.log(`\n收到 ${signal}，正在关闭呼噜岛服务器…`);
    server.close(() => {
      db.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

export default createApp;
