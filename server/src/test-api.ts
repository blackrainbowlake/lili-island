import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import type {
  AiGenerateResponse,
  AnswerSubmitResponse,
  ArcadeChestResponse,
  ExternalSyncResponse,
  GameBootstrapResponse,
  ImportQuestionsResponse,
  LearningStatsResponse,
  NextQuestionResponse,
  ParentSettings,
  PetState,
  QuestionItem,
  QuestionSource,
} from '../../shared/types.js';
import { classifyQuestionPace, extractSpellingWord } from '../../shared/questionPace.js';
import { createApp } from './index.js';

/* ------------------------------------------------------------------ */
/* 测试脚手架                                                          */
/* ------------------------------------------------------------------ */

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'purr-island-test-'));
const dbPath = path.join(tmpDir, 'test.sqlite');

let passed = 0;
let failed = 0;
const failures: string[] = [];

function ok(name: string): void {
  passed += 1;
  console.log(`  ✅ ${name}`);
}

function fail(name: string, error: unknown): void {
  failed += 1;
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  failures.push(`${name}\n${message}`);
  console.error(`  ❌ ${name}\n     ${error instanceof Error ? error.message : String(error)}`);
}

async function check(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    ok(name);
  } catch (error) {
    fail(name, error);
  }
}

async function main(): Promise<void> {
  const { app, db, close } = createApp(dbPath);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('无法取得测试端口');
  const base = `http://127.0.0.1:${address.port}`;

  console.log(`\n🐾 呼噜岛 API 集成测试\n   临时数据库: ${dbPath}\n   服务地址: ${base}\n`);

  async function api<T>(
    method: string,
    route: string,
    body?: unknown,
  ): Promise<{ status: number; data: T; headers: Headers }> {
    const response = await fetch(`${base}${route}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const contentType = response.headers.get('content-type') ?? '';
    const data = contentType.includes('application/json')
      ? ((await response.json()) as T)
      : ((await response.text()) as unknown as T);
    return { status: response.status, data, headers: response.headers };
  }

  const get = <T>(route: string) => api<T>('GET', route);
  const post = <T>(route: string, body?: unknown) => api<T>('POST', route, body);
  const put = <T>(route: string, body?: unknown) => api<T>('PUT', route, body);
  const del = <T>(route: string) => api<T>('DELETE', route);

  /* ------------------------------ 健康检查 ------------------------------ */

  await check('GET /api/health 返回 ok / sqlite', async () => {
    const { status, data } = await get<{ ok: boolean; name: string; db: string }>('/api/health');
    assert.equal(status, 200);
    assert.equal(data.ok, true);
    assert.equal(data.name, '小狸的呼噜岛');
    assert.equal(data.db, 'sqlite');
  });

  /* ------------------------------ bootstrap ---------------------------- */

  let bootstrap: GameBootstrapResponse | null = null;

  await check('GET /api/game/bootstrap 返回宠物 / 设置 / 进度 / 商店', async () => {
    const { status, data } = await get<GameBootstrapResponse>('/api/game/bootstrap');
    assert.equal(status, 200);
    bootstrap = data;

    assert.equal(data.pet.catName, '小狸');
    assert.equal(data.pet.hunger, 80);
    assert.equal(data.pet.mood, 85);
    assert.equal(data.pet.intimacy, 20);
    assert.equal(data.pet.level, 1);
    assert.equal(data.pet.coins, 40);
    assert.equal(data.pet.activeAccessory, 'acc_scarf');
    assert.deepEqual(data.pet.ownedAccessories, ['none', 'acc_scarf']);
    assert.deepEqual(data.pet.ownedDecors, []);
    assert.deepEqual(data.pet.placedDecors, []);
    assert.deepEqual(data.pet.snacks, { dried_fish: 2, cat_can: 1, catnip_treat: 1 });
    assert.equal(data.pet.streakDays, 1);
    assert.equal(data.pet.totalCorrect, 0);
    assert.equal(data.pet.gardenGrowth, 1);
    assert.equal(data.pet.harborLights, 1);

    // 设置里不能出现明文 PIN
    assert.equal((data.settings as unknown as Record<string, unknown>).pinCode, undefined);
    assert.equal(data.settings.hasCustomPin, false);
    assert.deepEqual(data.settings.dailyLimits, { math: 8, chinese: 8, english: 8 });
    assert.deepEqual(data.settings.activeStages, { math: 2, chinese: 2, english: 2 });
    assert.equal(data.settings.adaptiveDifficulty, true);
    assert.equal(data.settings.ttsMode, 'browser');
    assert.equal(data.settings.ttsRate, 0.9);
    assert.equal(data.settings.gradeProfile, '小学一年级上（第3个月）');

    for (const subject of ['math', 'chinese', 'english'] as const) {
      const progress = data.dailyProgress[subject];
      assert.equal(progress.limit, 8);
      assert.equal(progress.completedToday, 0);
      assert.equal(progress.remaining, 8);
      assert.equal(progress.reachedLimit, false);
      assert.equal(progress.activeStage, 2);
      assert.equal(progress.pendingMistakes, 0);
    }

    assert.equal(data.shopCatalog.length, 10);
    const snack = data.shopCatalog.find((item) => item.id === 'dried_fish');
    assert.ok(snack);
    assert.equal(snack.price, 10);
    assert.equal(snack.hungerBoost, 25);
    assert.equal(snack.moodBoost, 10);
    assert.equal(snack.intimacyBoost, 8);
    const decor = data.shopCatalog.find((item) => item.id === 'decor_cat_tree');
    assert.ok(decor);
    assert.equal(decor.category, 'decor');
    assert.equal(decor.price, 80);

    assert.ok(data.todayGoalText.length > 0);
  });

  // 功能流程测试期间先关掉自适应，让 activeStage 稳定停在 2；
  // 后面的「自适应难度」小节会显式打开它。
  db.updateSettings({ adaptiveDifficulty: false });

  /* --------------------------- next-question --------------------------- */

  const questionBySubject: Record<string, NextQuestionResponse> = {};

  for (const subject of ['math', 'chinese', 'english'] as const) {
    await check(`GET /api/game/next-question?subject=${subject} 返回合法题目`, async () => {
      const { status, data } = await get<NextQuestionResponse>(
        `/api/game/next-question?subject=${subject}&mode=normal`,
      );
      assert.equal(status, 200);
      assert.equal(data.reachedDailyLimit, false);
      assert.ok(data.question, '应当返回一道题');
      const question = data.question as QuestionItem;
      assert.equal(question.subject, subject);
      assert.ok(question.stage >= 1 && question.stage <= 4);
      assert.ok(question.options.length >= 2);
      assert.ok(
        question.options.some((option) => option.id === question.answer),
        'answer 必须匹配某个选项 id',
      );
      assert.ok(question.prompt.length > 0);
      assert.ok(question.hint.length > 0);
      assert.ok(question.knowledgeTag.length > 0);
      assert.equal(question.audioLang, subject === 'english' ? 'en-US' : 'zh-CN');
      assert.equal(data.activeStage, 2);
      assert.equal(typeof data.catPrompt, 'string');
      questionBySubject[subject] = data;
    });
  }

  /* -------------------------- 答错：温和提示 --------------------------- */

  const mathQuestion = questionBySubject.math.question as QuestionItem;
  const wrongOption = mathQuestion.options.find((option) => option.id !== mathQuestion.answer)!;

  await check('POST /api/game/answer 答错 → 温和提示 + 记录错题', async () => {
    const { status, data } = await post<AnswerSubmitResponse>('/api/game/answer', {
      questionId: mathQuestion.id,
      selectedOptionId: wrongOption.id,
      attemptNumber: 1,
    });
    assert.equal(status, 200);
    assert.equal(data.correct, false);
    assert.equal(data.correctOptionId, mathQuestion.answer);
    assert.ok(data.hint && data.hint.length > 0, '答错必须给 hint');
    assert.equal(data.rewards.coins, 0);
    assert.equal(data.rewards.intimacy, 0);
    assert.ok(!/错了|笨|真差/.test(data.catMessage), '不能出现打击性措辞');
    assert.ok(data.pet.coins >= 40, '答错不扣金币');

    const stats = await get<LearningStatsResponse>('/api/admin/stats');
    const mistake = stats.data.mistakes.find((entry) => entry.questionId === mathQuestion.id);
    assert.ok(mistake, '错题应当被记录');
    assert.equal(mistake.mastered, false);
    assert.equal(mistake.wrongCount, 1);
    assert.equal(data.dailyProgress.math.pendingMistakes, 1);
  });

  /* ------------------------ 答对：奖励与成长 --------------------------- */

  const chineseQuestion = questionBySubject.chinese.question as QuestionItem;
  const englishQuestion = questionBySubject.english.question as QuestionItem;

  await check('POST /api/game/answer 首次答对 → 金币/亲密度/心情/花园成长', async () => {
    const before = (await get<GameBootstrapResponse>('/api/game/bootstrap')).data.pet;
    const { status, data } = await post<AnswerSubmitResponse>('/api/game/answer', {
      questionId: chineseQuestion.id,
      selectedOptionId: chineseQuestion.answer,
      attemptNumber: 1,
    });
    assert.equal(status, 200);
    assert.equal(data.correct, true);
    assert.equal(data.rewards.coins, 12);
    assert.equal(data.rewards.intimacy, 15);
    assert.equal(data.rewards.mood, 6);
    assert.equal(data.pet.coins, before.coins + 12);
    assert.equal(data.pet.intimacy, before.intimacy + 15);
    assert.equal(data.pet.mood, Math.min(100, before.mood + 6));
    assert.equal(data.pet.totalCorrect, before.totalCorrect + 1);
    assert.equal(data.pet.gardenGrowth, Math.min(6, before.gardenGrowth + 1));
    assert.equal(data.dailyProgress.chinese.completedToday, 1);
    assert.equal(data.dailyProgress.chinese.correctToday, 1);
  });

  await check('POST /api/game/answer 英语答对 → 港口灯光成长', async () => {
    const before = (await get<GameBootstrapResponse>('/api/game/bootstrap')).data.pet;
    const { data } = await post<AnswerSubmitResponse>('/api/game/answer', {
      questionId: englishQuestion.id,
      selectedOptionId: englishQuestion.answer,
      attemptNumber: 1,
    });
    assert.equal(data.correct, true);
    assert.equal(data.pet.harborLights, Math.min(6, before.harborLights + 1));
    assert.equal(data.pet.gardenGrowth, before.gardenGrowth, '英语不应改变花园成长');
  });

  await check('错题答对后标记 mastered 并给出提示后奖励', async () => {
    const { data } = await post<AnswerSubmitResponse>('/api/game/answer', {
      questionId: mathQuestion.id,
      selectedOptionId: mathQuestion.answer,
      attemptNumber: 2,
      isReviewMistake: true,
    });
    assert.equal(data.correct, true);
    assert.equal(data.rewards.coins, 6, '提示后答对金币减半');
    assert.equal(data.rewards.intimacy, 8);
    assert.equal(data.rewards.mood, 3);

    const stats = await get<LearningStatsResponse>('/api/admin/stats');
    const mistake = stats.data.mistakes.find((entry) => entry.questionId === mathQuestion.id);
    assert.ok(mistake);
    assert.equal(mistake.mastered, true);
    assert.equal(stats.data.summary.unmasteredMistakes, 0);

    // 前面的答错会让自适应连击累计，这里清零，避免影响后续阶段断言
    db.setAppJson('adaptive_streaks', {});
  });

  /* ------------------------------ 复习模式 ----------------------------- */

  await check('review 模式无错题时回退到普通题目', async () => {
    const { status, data } = await get<NextQuestionResponse>(
      '/api/game/next-question?subject=math&mode=review',
    );
    assert.equal(status, 200);
    assert.equal(data.reachedDailyLimit, false);
    assert.ok(data.question);
  });

  await check('review 模式优先返回未掌握错题', async () => {
    const mathQ = (await get<NextQuestionResponse>('/api/game/next-question?subject=math')).data
      .question as QuestionItem;
    const wrong = mathQ.options.find((option) => option.id !== mathQ.answer)!;
    await post<AnswerSubmitResponse>('/api/game/answer', {
      questionId: mathQ.id,
      selectedOptionId: wrong.id,
      attemptNumber: 1,
    });

    const { data } = await get<NextQuestionResponse>('/api/game/next-question?subject=math&mode=review');
    assert.equal(data.isReviewMistake, true);
    assert.ok(data.question);
    assert.equal(data.question?.id, mathQ.id);

    // 收尾：把这题答对，避免影响后续断言
    await post<AnswerSubmitResponse>('/api/game/answer', {
      questionId: mathQ.id,
      selectedOptionId: mathQ.answer,
      attemptNumber: 2,
      isReviewMistake: true,
    });
  });

  /* ---------------------------- 宠物互动 ------------------------------ */

  await check('POST /api/game/pet/interact 抚摸/逗猫棒/毛线球', async () => {
    for (const action of ['pet', 'feather_wand', 'yarn_ball']) {
      const before = (await get<GameBootstrapResponse>('/api/game/bootstrap')).data.pet;
      const { status, data } = await post<{ pet: PetState; catMessage: string }>(
        '/api/game/pet/interact',
        { action },
      );
      assert.equal(status, 200);
      assert.ok(data.catMessage.length > 0);
      assert.ok(data.pet.mood >= before.mood, '互动不应该降低心情');
      assert.ok(data.pet.intimacy >= before.intimacy);
    }
  });

  await check('POST /api/game/pet/interact feed 消耗零食并提升饥饿度', async () => {
    const before = (await get<GameBootstrapResponse>('/api/game/bootstrap')).data.pet;
    assert.equal(before.snacks.dried_fish, 2);
    const { status, data } = await post<{ pet: PetState; catMessage: string }>(
      '/api/game/pet/interact',
      { action: 'feed', snackId: 'dried_fish' },
    );
    assert.equal(status, 200);
    assert.equal(data.pet.snacks.dried_fish, 1);
    assert.ok(data.pet.hunger >= before.hunger);
    assert.ok(data.pet.intimacy >= before.intimacy + 8);
  });

  await check('没有库存的零食喂食返回 400', async () => {
    // catnip_treat 初始库存 1：第一次成功，第二次应当库存不足
    const first = await post('/api/game/pet/interact', {
      action: 'feed',
      snackId: 'catnip_treat',
    });
    assert.equal(first.status, 200);
    const second = await post('/api/game/pet/interact', {
      action: 'feed',
      snackId: 'catnip_treat',
    });
    assert.equal(second.status, 400);
  });

  /* ------------------------------ 商店 -------------------------------- */

  await check('POST /api/game/shop/buy 购买零食 + 扣金币', async () => {
    const before = (await get<GameBootstrapResponse>('/api/game/bootstrap')).data.pet;
    const { status, data } = await post<{ pet: PetState; message: string }>('/api/game/shop/buy', {
      itemId: 'cat_can',
    });
    assert.equal(status, 200);
    assert.equal(data.pet.coins, before.coins - 20);
    assert.equal(data.pet.snacks.cat_can, before.snacks.cat_can + 1);
    assert.ok(data.message.includes('猫罐头'));
  });

  await check('POST /api/game/shop/buy 购买配饰并自动戴上', async () => {
    const before = (await get<GameBootstrapResponse>('/api/game/bootstrap')).data.pet;
    assert.ok(before.coins >= 45, `金币不足: ${before.coins}`);
    const { status, data } = await post<{ pet: PetState; message: string }>('/api/game/shop/buy', {
      itemId: 'acc_bow',
    });
    assert.equal(status, 200);
    assert.equal(data.pet.coins, before.coins - 45);
    assert.ok(data.pet.ownedAccessories.includes('acc_bow'));
    assert.equal(data.pet.activeAccessory, 'acc_bow');
  });

  await check('重复购买已拥有的配饰返回 400', async () => {
    const { status } = await post('/api/game/shop/buy', { itemId: 'acc_bow' });
    assert.equal(status, 400);
  });

  await check('POST /api/game/pet/equip 切换配饰', async () => {
    const { status, data } = await post<{ pet: PetState }>('/api/game/pet/equip', {
      accessoryId: 'acc_scarf',
    });
    assert.equal(status, 200);
    assert.equal(data.pet.activeAccessory, 'acc_scarf');
    const off = await post<{ pet: PetState }>('/api/game/pet/equip', { accessoryId: 'none' });
    assert.equal(off.data.pet.activeAccessory, 'none');
    const back = await post<{ pet: PetState }>('/api/game/pet/equip', { accessoryId: 'acc_bow' });
    assert.equal(back.data.pet.activeAccessory, 'acc_bow');
  });

  await check('未拥有的配饰无法装备（400）', async () => {
    const { status } = await post('/api/game/pet/equip', { accessoryId: 'acc_hat' });
    assert.equal(status, 400);
  });

  await check('金币不足时购买返回 400', async () => {
    // 把金币清零，确保任何商品都买不起
    db.updatePet((pet) => {
      pet.coins = 0;
    });
    const { status, data } = await post<{ message: string }>('/api/game/shop/buy', {
      itemId: 'decor_cat_tree',
    });
    assert.equal(status, 400);
    assert.ok(data.message.includes('金币'));
    // 复原一些金币，供后续装饰测试使用
    db.updatePet((pet) => {
      pet.coins = 200;
    });
  });

  /* ---------------------------- 岛屿装饰 ------------------------------ */

  let boughtDecor = false;

  await check('POST /api/game/shop/buy 购买装饰 + toggle-decor 摆放/收回', async () => {
    const before = (await get<GameBootstrapResponse>('/api/game/bootstrap')).data.pet;
    assert.ok(before.coins >= 30, `金币不足: ${before.coins}`);
    const { status, data } = await post<{ pet: PetState; message: string }>('/api/game/shop/buy', {
      itemId: 'decor_bowl',
    });
    assert.equal(status, 200);
    assert.ok(data.pet.ownedDecors.includes('decor_bowl'));
    assert.equal(data.pet.coins, before.coins - 30);
    boughtDecor = true;

    const placed = await post<{ pet: PetState }>('/api/game/island/toggle-decor', {
      decorId: 'decor_bowl',
    });
    assert.equal(placed.status, 200);
    assert.ok(placed.data.pet.placedDecors.includes('decor_bowl'));

    const removed = await post<{ pet: PetState }>('/api/game/island/toggle-decor', {
      decorId: 'decor_bowl',
    });
    assert.equal(removed.data.pet.placedDecors.includes('decor_bowl'), false);
  });

  await check('未拥有的装饰无法摆放（400）', async () => {
    assert.equal(boughtDecor, true);
    const { status } = await post('/api/game/island/toggle-decor', { decorId: 'decor_umbrella' });
    assert.equal(status, 400);
  });

  /* --------------------------- 家长门禁 ------------------------------- */

  await check('POST /api/admin/verify-gate 正确 / 错误 PIN', async () => {
    const good = await post<{ ok: boolean }>('/api/admin/verify-gate', { pin: '1234' });
    assert.equal(good.status, 200);
    assert.equal(good.data.ok, true);
    const bad = await post<{ ok: boolean; message?: string }>('/api/admin/verify-gate', {
      pin: '9999',
    });
    assert.equal(bad.data.ok, false);
    assert.ok(bad.data.message);
  });

  /* ---------------------------- 设置更新 ------------------------------ */

  await check('GET/PUT /api/admin/settings 读写设置与猫名', async () => {
    const before = await get<ParentSettings & { catName: string }>('/api/admin/settings');
    assert.equal(before.status, 200);
    assert.equal(before.data.pinCode, '1234');
    assert.equal(before.data.catName, '小狸');

    const updated = await put<ParentSettings & { catName: string }>('/api/admin/settings', {
      catName: '小狸花',
      dailyLimits: { math: 5, chinese: 6, english: 7 },
      activeStages: { math: 3, chinese: 2, english: 1 },
      adaptiveDifficulty: false,
      ttsRate: 1.1,
      gradeProfile: '小学一年级下（衔接）',
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.catName, '小狸花');
    assert.deepEqual(updated.data.dailyLimits, { math: 5, chinese: 6, english: 7 });
    assert.deepEqual(updated.data.activeStages, { math: 3, chinese: 2, english: 1 });
    assert.equal(updated.data.adaptiveDifficulty, false);
    assert.equal(updated.data.ttsRate, 1.1);
    assert.equal(updated.data.gradeProfile, '小学一年级下（衔接）');

    const reloaded = await get<ParentSettings & { catName: string }>('/api/admin/settings');
    assert.deepEqual(reloaded.data, updated.data);

    // 恢复默认，避免影响后续每日上限断言
    const restored = await put<ParentSettings & { catName: string }>('/api/admin/settings', {
      catName: '小狸',
      dailyLimits: { math: 8, chinese: 8, english: 8 },
      activeStages: { math: 2, chinese: 2, english: 2 },
      adaptiveDifficulty: false,
      ttsRate: 0.9,
      gradeProfile: '小学一年级上（第3个月）',
    });
    assert.equal(restored.data.catName, '小狸');
  });

  await check('PUT /api/admin/settings 非法 ttsRate 返回 400', async () => {
    const { status } = await put('/api/admin/settings', { ttsRate: 3 });
    assert.equal(status, 400);
  });

  /* --------------------------- 每日上限 ------------------------------- */

  await check('达到每日上限后 next-question 返回 reachedDailyLimit', async () => {
    await put('/api/admin/settings', { dailyLimits: { math: 1, chinese: 8, english: 8 } });
    // math 今天已经做过题了（前面答过），上限设为 1 应立刻触顶
    const { data } = await get<NextQuestionResponse>(
      '/api/game/next-question?subject=math&mode=normal',
    );
    assert.equal(data.reachedDailyLimit, true);
    assert.equal(data.question, null);
    assert.equal(data.remainingToday, 0);

    const review = await get<NextQuestionResponse>('/api/game/next-question?subject=math&mode=review');
    assert.equal(review.data.reachedDailyLimit, false, 'review 模式不受每日上限限制');

    await put('/api/admin/settings', { dailyLimits: { math: 8, chinese: 8, english: 8 } });
  });

  /* ---------------------------- 统计面板 ------------------------------ */

  await check('GET /api/admin/stats 聚合正确', async () => {
    const { status, data } = await get<LearningStatsResponse>('/api/admin/stats');
    assert.equal(status, 200);
    assert.ok(data.summary.totalAttempts > 0);
    assert.ok(data.summary.totalCorrect > 0);
    assert.ok(data.summary.overallAccuracy > 0 && data.summary.overallAccuracy <= 1);
    assert.ok(data.summary.todayTotal > 0);
    assert.ok(Array.isArray(data.mistakes));
    assert.equal(data.recentDays.length, 7);
    for (const day of data.recentDays) {
      assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(day.date));
      assert.ok(day.math >= 0 && day.chinese >= 0 && day.english >= 0);
    }
    for (const subject of ['math', 'chinese', 'english'] as const) {
      const entry = data.bySubject[subject];
      assert.ok(entry.attempts >= 0);
      assert.ok(entry.accuracy >= 0 && entry.accuracy <= 1);
      assert.equal(entry.limit, 8);
      assert.ok(entry.activeStage >= 1 && entry.activeStage <= 4);
      assert.ok(Array.isArray(entry.weakTags));
    }
  });

  await check('POST /api/admin/mistakes/:id/master 手动标记掌握', async () => {
    const stats = await get<LearningStatsResponse>('/api/admin/stats');
    const anyMistake = stats.data.mistakes[0];
    if (!anyMistake) {
      // 制造一条错题
      const q = (await get<NextQuestionResponse>('/api/game/next-question?subject=math')).data
        .question as QuestionItem;
      const wrong = q.options.find((option) => option.id !== q.answer)!;
      await post('/api/game/answer', {
        questionId: q.id,
        selectedOptionId: wrong.id,
        attemptNumber: 1,
      });
    }
    const list = await get<LearningStatsResponse>('/api/admin/stats');
    const target = list.data.mistakes[0];
    assert.ok(target, '应当有错题记录');
    const { status, data } = await post<{ ok: boolean }>(
      `/api/admin/mistakes/${target.id}/master`,
      { mastered: true },
    );
    assert.equal(status, 200);
    assert.equal(data.ok, true);
    const after = await get<LearningStatsResponse>('/api/admin/stats');
    const updated = after.data.mistakes.find((entry) => entry.id === target.id);
    assert.ok(updated);
    assert.equal(updated.mastered, true);
  });

  /* ----------------------------- 题源 CRUD ---------------------------- */

  await check('GET /api/admin/sources 返回 4 个默认题源', async () => {
    const { status, data } = await get<QuestionSource[]>('/api/admin/sources');
    assert.equal(status, 200);
    const ids = data.map((source) => source.id);
    assert.ok(ids.includes('src_builtin_g1'));
    assert.ok(ids.includes('src_custom_parent'));
    assert.ok(ids.includes('src_ai_dynamic'));
    assert.ok(ids.includes('src_external_demo'));
    const builtin = data.find((source) => source.id === 'src_builtin_g1')!;
    assert.equal(builtin.type, 'builtin');
    assert.equal(builtin.enabled, true);
    assert.equal(builtin.weight, 70);
    assert.ok((builtin.questionCount ?? 0) >= 96, `内置题目数量不足: ${builtin.questionCount}`);
    const external = data.find((source) => source.id === 'src_external_demo')!;
    assert.equal(external.type, 'external_url');
    assert.equal(external.config.externalUrl, 'http://127.0.0.1:3001/api/demo-external-feed');
  });

  let customSourceId = '';

  await check('POST /api/admin/sources 创建题源', async () => {
    const { status, data } = await post<QuestionSource>('/api/admin/sources', {
      name: '测试题源',
      type: 'custom',
      subjects: ['math', 'english'],
      weight: 88,
      enabled: true,
    });
    assert.equal(status, 201);
    assert.equal(data.name, '测试题源');
    assert.equal(data.weight, 88);
    assert.deepEqual(data.subjects, ['math', 'english']);
    customSourceId = data.id;
  });

  await check('PUT /api/admin/sources/:id 更新题源', async () => {
    const { status, data } = await put<QuestionSource>(`/api/admin/sources/${customSourceId}`, {
      name: '测试题源（已改名）',
      weight: 42,
      enabled: false,
    });
    assert.equal(status, 200);
    assert.equal(data.name, '测试题源（已改名）');
    assert.equal(data.weight, 42);
    assert.equal(data.enabled, false);
  });

  /* --------------------------- 题目 CRUD ------------------------------ */

  await check('GET /api/admin/questions 列表 / 过滤 / 搜索', async () => {
    const all = await get<{ items: QuestionItem[]; total: number }>(
      '/api/admin/questions?limit=500',
    );
    assert.equal(all.status, 200);
    assert.ok(all.data.total >= 96, `内置题目总数不足: ${all.data.total}`);

    const mathStage2 = await get<{ items: QuestionItem[]; total: number }>(
      '/api/admin/questions?subject=math&stage=2&limit=100',
    );
    assert.ok(mathStage2.data.total >= 10);
    for (const item of mathStage2.data.items) {
      assert.equal(item.subject, 'math');
      assert.equal(item.stage, 2);
    }

    const searched = await get<{ items: QuestionItem[]; total: number }>(
      `/api/admin/questions?search=${encodeURIComponent('进位加法')}`,
    );
    assert.ok(searched.data.total >= 1);

    const bySource = await get<{ items: QuestionItem[]; total: number }>(
      '/api/admin/questions?sourceId=src_builtin_g1&limit=5',
    );
    assert.ok(bySource.data.items.length > 0);
    assert.ok(bySource.data.items.every((item) => item.sourceId === 'src_builtin_g1'));
  });

  let createdQuestionId = '';

  await check('POST /api/admin/questions 创建题目', async () => {
    const { status, data } = await post<QuestionItem>('/api/admin/questions', {
      subject: 'math',
      stage: 2,
      questionType: 'chest_open',
      prompt: '测试：8 + 4 等于几？',
      audioText: '八加四等于几？',
      audioLang: 'zh-CN',
      options: [
        { id: 'a', label: '11' },
        { id: 'b', label: '12' },
        { id: 'c', label: '13' },
      ],
      answer: 'b',
      hint: '8 差 2 凑成 10。',
      explanation: '8 + 4 = 12。',
      knowledgeTag: '测试知识点',
      sourceId: 'src_custom_parent',
    });
    assert.equal(status, 201);
    assert.equal(data.answer, 'b');
    assert.equal(data.approved, true);
    assert.equal(data.sourceType, 'custom');
    assert.ok(data.createdAt);
    createdQuestionId = data.id;
  });

  await check('PUT /api/admin/questions/:id 更新题目', async () => {
    const { status, data } = await put<QuestionItem>(`/api/admin/questions/${createdQuestionId}`, {
      prompt: '测试：8 + 4 等于几？（已更新）',
      answer: 'c',
    });
    assert.equal(status, 200);
    assert.ok(data.prompt.includes('已更新'));
    assert.equal(data.answer, 'c');
  });

  await check('非法题目（answer 不匹配选项）返回 400', async () => {
    const { status } = await post('/api/admin/questions', {
      subject: 'math',
      stage: 1,
      questionType: 'choice',
      prompt: '坏题',
      options: [
        { id: 'a', label: '1' },
        { id: 'b', label: '2' },
      ],
      answer: 'z',
    });
    assert.equal(status, 400);
  });

  await check('DELETE /api/admin/questions/:id 删除题目', async () => {
    const { status, data } = await del<{ ok: boolean }>(
      `/api/admin/questions/${createdQuestionId}`,
    );
    assert.equal(status, 200);
    assert.equal(data.ok, true);
    const again = await del(`/api/admin/questions/${createdQuestionId}`);
    assert.equal(again.status, 404);
  });

  /* ---------------------------- 模板下载 ------------------------------ */

  await check('GET /api/admin/questions/template?format=csv 返回 CSV 模板', async () => {
    const response = await fetch(`${base}/api/admin/questions/template?format=csv`);
    assert.equal(response.status, 200);
    assert.ok(response.headers.get('content-type')?.includes('text/csv'));
    assert.ok(response.headers.get('content-disposition')?.includes('attachment'));
    const text = await response.text();
    assert.ok(text.includes('subject'));
    assert.ok(text.includes('answerIndex'));
    assert.ok(text.includes('optionA'));
  });

  await check('GET /api/admin/questions/template?format=json 返回 JSON 模板', async () => {
    const response = await fetch(`${base}/api/admin/questions/template?format=json`);
    assert.equal(response.status, 200);
    assert.ok(response.headers.get('content-type')?.includes('application/json'));
    const raw = await response.text();
    const parsed = JSON.parse(raw) as { questions: unknown[] };
    assert.ok(Array.isArray(parsed.questions));
    assert.ok(parsed.questions.length >= 1);
  });

  /* ----------------------------- 批量导入 ----------------------------- */

  await check('POST /api/admin/questions/import CSV 导入', async () => {
    const csv = [
      'id,subject,stage,questionType,prompt,audioText,audioLang,optionA,optionB,optionC,optionD,answerIndex,hint,explanation,knowledgeTag',
      'csv_test_01,math,2,fish_catch,"CSV 测试：7 + 5 等于几？",七加五等于几？,zh-CN,11,12,13,14,2,7 差 3 凑成 10,7 + 5 = 12,20以内进位加法',
      'csv_test_02,english,2,word_pic,What is "water"? ,What is water?,en-US,水,火,风,土,1,喝的东西,water 是水,水果食物',
    ].join('\n');

    const { status, data } = await post<ImportQuestionsResponse>('/api/admin/questions/import', {
      sourceId: 'src_custom_parent',
      format: 'csv',
      payload: csv,
    });
    assert.equal(status, 200);
    assert.equal(data.importedCount, 2);
    assert.equal(data.errors.length, 0);

    const list = await get<{ items: QuestionItem[]; total: number }>(
      `/api/admin/questions?search=${encodeURIComponent('CSV 测试')}`,
    );
    assert.equal(list.data.total, 1);
    const imported = list.data.items[0];
    assert.equal(imported.answer, 'o2');
    assert.equal(imported.options[1].label, '12');
    assert.equal(imported.sourceId, 'src_custom_parent');
  });

  await check('CSV 导入重复 id 会被跳过', async () => {
    const csv = [
      'id,subject,stage,prompt,optionA,optionB,answerIndex',
      'csv_test_01,math,2,重复题,1,2,1',
    ].join('\n');
    const { data } = await post<ImportQuestionsResponse>('/api/admin/questions/import', {
      sourceId: 'src_custom_parent',
      format: 'csv',
      payload: csv,
    });
    assert.equal(data.importedCount, 0);
    assert.equal(data.skippedCount, 1);
  });

  await check('POST /api/admin/questions/import JSON 导入', async () => {
    const payload = JSON.stringify({
      questions: [
        {
          id: 'json_test_01',
          subject: 'chinese',
          stage: 2,
          questionType: 'hanzi_pick',
          prompt: 'JSON 测试：“上”的反义词是？',
          audioText: '上的反义词是？',
          audioLang: 'zh-CN',
          options: [
            { id: 'o1', label: '下' },
            { id: 'o2', label: '左' },
            { id: 'o3', label: '右' },
          ],
          answer: 'o1',
          hint: '上和下是一对。',
          explanation: '“上”和“下”是一对反义词。',
          knowledgeTag: '反义词',
        },
      ],
    });
    const { status, data } = await post<ImportQuestionsResponse>(
      '/api/admin/questions/import',
      { sourceId: 'src_custom_parent', format: 'json', payload },
    );
    assert.equal(status, 200);
    assert.equal(data.importedCount, 1);
    assert.equal(data.errors.length, 0);
  });

  await check('JSON 导入错误数据返回 errors 而不是崩溃', async () => {
    const payload = JSON.stringify({
      questions: [{ subject: 'math', stage: 99, prompt: '坏题', options: [], answer: 'x' }],
    });
    const { status, data } = await post<ImportQuestionsResponse>(
      '/api/admin/questions/import',
      { sourceId: 'src_custom_parent', format: 'json', payload },
    );
    assert.equal(status, 200);
    assert.equal(data.importedCount, 0);
    assert.ok(data.errors.length > 0);
  });

  /* ----------------------------- AI 生成 ------------------------------ */

  await check('POST /api/admin/sources/:id/ai-generate 无 Key 时回退示范题', async () => {
    const { status, data } = await post<AiGenerateResponse>(
      '/api/admin/sources/src_ai_dynamic/ai-generate',
      {
        subject: 'math',
        stage: 2,
        count: 3,
        focusWeakPoints: true,
        topicHint: '凑十法',
      },
    );
    assert.equal(status, 200);
    assert.equal(data.usedFallbackMock, true);
    assert.ok(data.message.length > 0);
    assert.equal(data.generated.length, 3);
    assert.equal(data.savedCount, 0);
    for (const question of data.generated) {
      assert.equal(question.subject, 'math');
      assert.equal(question.stage, 2);
      assert.equal(question.approved, false);
      assert.ok(question.options.some((option) => option.id === question.answer));
      assert.ok(question.prompt.length > 0);
      assert.ok(question.hint.length > 0);
      assert.ok(question.knowledgeTag.includes('凑十法'));
    }
  });

  await check('AI 生成 saveDirectly 会直接入库', async () => {
    const { data } = await post<AiGenerateResponse>(
      '/api/admin/sources/src_ai_dynamic/ai-generate',
      { subject: 'chinese', stage: 2, count: 2, saveDirectly: true },
    );
    assert.equal(data.usedFallbackMock, true);
    assert.equal(data.savedCount, 2);
    const list = await get<{ items: QuestionItem[]; total: number }>(
      '/api/admin/questions?sourceId=src_ai_dynamic&limit=50',
    );
    assert.ok(list.data.total >= 2);
  });

  await check('AI 生成对不存在的题源返回 404', async () => {
    const { status } = await post('/api/admin/sources/src_missing/ai-generate', {
      subject: 'math',
      stage: 1,
      count: 1,
    });
    assert.equal(status, 404);
  });

  /* -------------------------- 外部题库同步 ---------------------------- */

  await check('GET /api/demo-external-feed 返回 9 道示范题', async () => {
    const { status, data } = await get<{ name: string; questions: QuestionItem[] }>(
      '/api/demo-external-feed',
    );
    assert.equal(status, 200);
    assert.ok(data.name.length > 0);
    assert.equal(data.questions.length, 9);
    const subjects = new Set(data.questions.map((question) => question.subject));
    assert.ok(subjects.has('math'));
    assert.ok(subjects.has('chinese'));
    assert.ok(subjects.has('english'));
    for (const question of data.questions) {
      assert.ok(question.options.some((option) => option.id === question.answer));
    }
  });

  await check('POST /api/admin/sources/:id/sync-external 同步真实运行中的 feed', async () => {
    // 把默认 externalUrl 指向本测试服务，避免依赖 3001 端口
    await put<QuestionSource>('/api/admin/sources/src_external_demo', {
      enabled: true,
      config: { externalUrl: `${base}/api/demo-external-feed` },
    });

    const { status, data } = await post<ExternalSyncResponse>(
      '/api/admin/sources/src_external_demo/sync-external',
    );
    assert.equal(status, 200);
    assert.equal(data.syncedCount, 9);
    assert.equal(data.url, `${base}/api/demo-external-feed`);
    assert.ok(data.sourceName.length > 0);
    assert.ok(data.message.includes('9'));

    const sources = await get<QuestionSource[]>('/api/admin/sources');
    const external = sources.data.find((source) => source.id === 'src_external_demo')!;
    assert.ok(external.lastSyncedAt, 'lastSyncedAt 应当被更新');
    assert.ok((external.questionCount ?? 0) >= 9);

    // 再同步一次：应当全部跳过
    const again = await post<ExternalSyncResponse>(
      '/api/admin/sources/src_external_demo/sync-external',
    );
    assert.equal(again.data.syncedCount, 0);
  });

  await check('同步不可达 URL 返回 502', async () => {
    await put<QuestionSource>('/api/admin/sources/src_external_demo', {
      config: { externalUrl: 'http://127.0.0.1:1/nope.json' },
    });
    const { status } = await post('/api/admin/sources/src_external_demo/sync-external');
    assert.equal(status, 502);
  });

  /* ------------------------------- TTS -------------------------------- */

  await check('POST /api/tts/speak 未配置 Key 返回 501 browser 回退', async () => {
    const { status, data } = await post<{ fallback: string; message: string }>(
      '/api/tts/speak',
      { text: '小狸你好呀', lang: 'zh-CN' },
    );
    assert.equal(status, 501);
    assert.equal(data.fallback, 'browser');
    assert.ok(data.message.length > 0);
  });

  await check('POST /api/tts/speak 空文本返回 400', async () => {
    const { status } = await post('/api/tts/speak', { text: '', lang: 'zh-CN' });
    assert.equal(status, 400);
  });

  /* ---------------------- 自定义小狸 3D GLB 模型 ---------------------- */

  interface CustomCatModelStatus {
    exists: boolean;
    sizeBytes: number;
    updatedAt: string | null;
  }

  await check('自定义小狸模型初始不存在，GET /api/custom-model/tabby_cat.glb 返回 404', async () => {
    const status = await get<CustomCatModelStatus>('/api/admin/custom-cat-model');
    assert.equal(status.status, 200);
    assert.equal(status.data.exists, false);
    assert.equal(status.data.sizeBytes, 0);
    assert.equal(status.data.updatedAt, null);

    const missing = await get<{ error: string }>('/api/custom-model/tabby_cat.glb');
    assert.equal(missing.status, 404);
    assert.equal(missing.data.error, 'not_found');
  });

  await check('POST /api/admin/custom-cat-model 非法 glTF 文件头返回 400', async () => {
    const bogus = Buffer.from('this-is-not-a-glb-file-at-all', 'utf8');
    const { status, data } = await post<{ message?: string }>('/api/admin/custom-cat-model', {
      dataBase64: bogus.toString('base64'),
      filename: 'bad.glb',
    });
    assert.equal(status, 400);
    assert.ok(
      data.message?.includes('缺少 glTF 文件头'),
      `错误提示应说明缺少 glTF 文件头: ${data.message}`,
    );

    const stillMissing = await get<CustomCatModelStatus>('/api/admin/custom-cat-model');
    assert.equal(stillMissing.data.exists, false);
  });

  let uploadedGlbBytes: Buffer | null = null;

  await check('POST /api/admin/custom-cat-model 上传合法 glb，GET /api/custom-model/tabby_cat.glb 返回二进制', async () => {
    // 构造一个最小合法 glb：12 字节文件头 + 一段 JSON chunk 内容
    const header = Buffer.from([
      0x67, 0x6c, 0x54, 0x46, // 'glTF'
      0x02, 0x00, 0x00, 0x00, // version 2
      0x1c, 0x00, 0x00, 0x00, // total length
    ]);
    const chunk = Buffer.from('{"asset":{"version":"2.0"}}', 'utf8');
    const glbBytes = Buffer.concat([header, chunk]);
    uploadedGlbBytes = glbBytes;

    const upload = await post<CustomCatModelStatus>('/api/admin/custom-cat-model', {
      dataBase64: glbBytes.toString('base64'),
      filename: 'tabby_cat_hd.glb',
    });
    assert.equal(upload.status, 200);
    assert.equal(upload.data.exists, true);
    assert.equal(upload.data.sizeBytes, glbBytes.length);
    assert.ok(upload.data.updatedAt && !Number.isNaN(Date.parse(upload.data.updatedAt)));

    const response = await fetch(`${base}/api/custom-model/tabby_cat.glb`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'model/gltf-binary');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const served = Buffer.from(await response.arrayBuffer());
    assert.deepEqual(served, glbBytes);
  });

  await check('DELETE /api/admin/custom-cat-model 清理模型并恢复 404', async () => {
    const { status, data } = await del<CustomCatModelStatus>('/api/admin/custom-cat-model');
    assert.equal(status, 200);
    assert.equal(data.exists, false);
    assert.equal(data.sizeBytes, 0);
    assert.equal(data.updatedAt, null);
    assert.ok(uploadedGlbBytes && uploadedGlbBytes.length > 12);

    const missing = await get<{ error: string }>('/api/custom-model/tabby_cat.glb');
    assert.equal(missing.status, 404);
    assert.equal(missing.data.error, 'not_found');
  });

  /* ---------------------------- 题源删除 ------------------------------ */

  await check('DELETE /api/admin/sources/:id 删除自定义题源', async () => {
    const { status, data } = await del<{ ok: boolean }>(`/api/admin/sources/${customSourceId}`);
    assert.equal(status, 200);
    assert.equal(data.ok, true);
    const list = await get<QuestionSource[]>('/api/admin/sources');
    assert.ok(!list.data.some((source) => source.id === customSourceId));
  });

  await check('内置题源不可删除（400）', async () => {
    const { status } = await del('/api/admin/sources/src_builtin_g1');
    assert.equal(status, 400);
  });

  /* ---------------------------- 未知路由 ------------------------------ */

  await check('未知路由返回 404 JSON', async () => {
    const { status, data } = await get<{ error: string }>('/api/not-exists');
    assert.equal(status, 404);
    assert.equal(data.error, 'not_found');
  });

  /* ------------------------- 自适应难度（直连 db） --------------------- */

  await check('连续 5 题首次答对自动升阶', async () => {
    // 自适应测试会连续做多道数学题，先把上限调高避免触发每日上限
    db.updateSettings({
      dailyLimits: { math: 40, chinese: 8, english: 8 },
      activeStages: { math: 1, chinese: 2, english: 2 },
      adaptiveDifficulty: true,
    });
    db.setAppJson('adaptive_streaks', {});

    const answers: AnswerSubmitResponse[] = [];
    for (let index = 0; index < 5; index += 1) {
      const next = (await get<NextQuestionResponse>('/api/game/next-question?subject=math')).data
        .question;
      assert.ok(next, '应当有题可做');
      answers.push(
        (
          await post<AnswerSubmitResponse>('/api/game/answer', {
            questionId: next.id,
            selectedOptionId: next.answer,
            attemptNumber: 1,
          })
        ).data,
      );
    }
    const last = answers[answers.length - 1];
    assert.ok(last, '应当收集到作答结果');
    assert.ok(last.stageChanged, '第 5 题后应当升阶');
    assert.equal(last.stageChanged?.reason, 'level_up');
    assert.equal(last.stageChanged?.previousStage, 1);
    assert.equal(last.stageChanged?.newStage, 2);
    assert.ok(last.pet.coins > 0);
  });

  await check('连续 2 题答错自动降阶', async () => {
    // 上限保持放宽（前面升阶测试已设为 40），保证还能抽到题
    db.updateSettings({
      activeStages: { math: 3, chinese: 2, english: 2 },
      adaptiveDifficulty: true,
    });
    db.setAppJson('adaptive_streaks', {});

    const answers: AnswerSubmitResponse[] = [];
    for (let index = 0; index < 2; index += 1) {
      const next = (await get<NextQuestionResponse>('/api/game/next-question?subject=math')).data
        .question;
      assert.ok(next);
      const wrong = next.options.find((option) => option.id !== next.answer);
      assert.ok(wrong);
      answers.push(
        (
          await post<AnswerSubmitResponse>('/api/game/answer', {
            questionId: next.id,
            selectedOptionId: wrong.id,
            attemptNumber: 1,
          })
        ).data,
      );
    }
    const last = answers[answers.length - 1];
    assert.ok(last, '应当收集到作答结果');
    assert.ok(last.stageChanged, '第 2 次答错后应当降阶');
    assert.equal(last.stageChanged?.reason, 'gentle_down');
    assert.equal(last.stageChanged?.newStage, 2);

    // 复原
    db.updateSettings({
      dailyLimits: { math: 8, chinese: 8, english: 8 },
      activeStages: { math: 2, chinese: 2, english: 2 },
    });
    db.setAppJson('adaptive_streaks', {});
  });

  /* ------------------------ 题库质量（seed 校验） ---------------------- */

  await check('内置题库覆盖 3 学科 × 4 阶段，且每题合法', async () => {
    const { data } = await get<{ items: QuestionItem[]; total: number }>(
      '/api/admin/questions?sourceId=src_builtin_g1&limit=1000',
    );
    const seen = new Set<string>();
    const counts: Record<string, Record<number, number>> = {
      math: {},
      chinese: {},
      english: {},
    };
    for (const question of data.items) {
      assert.ok(!seen.has(question.id), `题目 id 重复：${question.id}`);
      seen.add(question.id);
      assert.ok(question.prompt.trim().length > 0);
      assert.ok(question.audioText.trim().length > 0);
      assert.ok(question.hint.trim().length > 0);
      assert.ok(question.knowledgeTag.trim().length > 0);
      assert.equal(question.approved, true);
      assert.ok(question.options.length >= 2);
      assert.ok(question.options.some((option) => option.id === question.answer));
      assert.equal(
        question.audioLang,
        question.subject === 'english' ? 'en-US' : 'zh-CN',
      );
      const bucket = counts[question.subject];
      bucket[question.stage] = (bucket[question.stage] ?? 0) + 1;
    }
    for (const subject of ['math', 'chinese', 'english'] as const) {
      for (const stage of [1, 2, 3, 4] as const) {
        const count = counts[subject][stage] ?? 0;
        assert.ok(count >= 8, `${subject} stage ${stage} 只有 ${count} 道题（至少 8 道）`);
      }
    }
    assert.ok(data.total >= 96, `内置题库总数不足 96：${data.total}`);
  });

  /* -------------------- 游乐场 / 快慢题分级 / 孵蛋 -------------------- */

  await check('classifyQuestionPace 正确区分快答 / 稳答 / 五星深度思考题', async () => {
    const fastQ = {
      stage: 1 as const,
      questionType: 'word_pic' as const,
      prompt: '【一上 U1】"pencil" 是哪样文具？',
      knowledgeTag: '一上U1·基础夯实·School文具',
    };
    const thinkQ = {
      stage: 4 as const,
      questionType: 'choice' as const,
      prompt: '【一下·五星思维】小明排第 5，后面还有 7 人，这一队一共有多少人？',
      knowledgeTag: '一下·五星思维·排队问题',
    };
    const mediumQ = {
      stage: 2 as const,
      questionType: 'pinyin_match' as const,
      prompt: '【一上·平翘舌】选出“山”的正确拼音。',
      knowledgeTag: '一上·易错变式·平翘舌辨析',
    };
    assert.equal(classifyQuestionPace(fastQ), 'fast');
    assert.equal(classifyQuestionPace(thinkQ), 'think');
    assert.equal(classifyQuestionPace(mediumQ), 'medium');

    const englishItems = db.listQuestions({ subject: 'english', limit: 20 }).items;
    const pencil = englishItems.find((q) => q.id === 'g1_english_s1_01');
    assert.ok(pencil);
    assert.equal(extractSpellingWord(pencil), 'pencil');
  });

  await check('POST /api/game/arcade/claim-chest 领取宝箱奖励并掉落神秘蛋', async () => {
    const before = (await get<GameBootstrapResponse>('/api/game/bootstrap')).data.pet;
    const { status, data } = await post<ArcadeChestResponse>('/api/game/arcade/claim-chest', {
      gameId: 'lilypad_bridge',
      subject: 'math',
      perfectStreak: 4,
    });
    assert.equal(status, 200);
    assert.ok(data.coins >= 24);
    assert.equal(data.eggsAwarded, 1);
    assert.equal(data.pet.mysteryEggs, (before.mysteryEggs ?? 0) + 1);

    const bad = await post('/api/game/arcade/claim-chest', {
      gameId: 'unknown_game',
      subject: 'math',
    });
    assert.equal(bad.status, 400);
  });

  await check('答对满 5 题自动孵化海岛小伙伴 + POST /api/game/pet/companion 切换', async () => {
    db.updatePet((pet) => {
      pet.mysteryEggs = 1;
      pet.eggProgress = 4;
      pet.companions = [];
      pet.activeCompanion = null;
    });

    const sampleQ = db.listQuestions({ subject: 'math', limit: 5 }).items[0];
    assert.ok(sampleQ);
    const { status, data } = await post<AnswerSubmitResponse>('/api/game/answer', {
      questionId: sampleQ.id,
      selectedOptionId: sampleQ.answer,
      attemptNumber: 1,
    });
    assert.equal(status, 200);
    assert.equal(data.correct, true);
    assert.equal(data.eggEvent?.hatchedCompanion, 'crab_buddy');
    assert.ok(data.pet.companions?.includes('crab_buddy'));
    assert.equal(data.pet.activeCompanion, 'crab_buddy');

    // 取消同行伙伴
    const cleared = await post<{ pet: PetState }>('/api/game/pet/companion', {
      companionId: null,
    });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.data.pet.activeCompanion, null);

    // 重新设为同行伙伴
    const selected = await post<{ pet: PetState }>('/api/game/pet/companion', {
      companionId: 'crab_buddy',
    });
    assert.equal(selected.status, 200);
    assert.equal(selected.data.pet.activeCompanion, 'crab_buddy');

    // 未解锁的小伙伴拒绝切换
    const locked = await post('/api/game/pet/companion', {
      companionId: 'turtle_buddy',
    });
    assert.equal(locked.status, 400);
  });

  /* --------------------------- 收尾清理 ------------------------------- */

  // fetch/undici 会保持 keep-alive 连接，先全部关掉再 close，避免测试挂住。
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
  close();

  console.log(`\n${'─'.repeat(56)}`);
  console.log(`  通过 ${passed} 项，失败 ${failed} 项`);
  if (failed > 0) {
    console.log(`\n失败详情：\n${failures.join('\n\n')}`);
  }
  console.log(`${'─'.repeat(56)}\n`);

  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    /* Windows 上偶尔文件仍被占用，忽略即可 */
  }

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error('\n💥 测试运行失败：', error);
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
  process.exitCode = 1;
});
