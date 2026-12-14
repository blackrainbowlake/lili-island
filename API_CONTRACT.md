# 《小狸的呼噜岛》前后端接口与数据契约 (API Contract)

所有 TypeScript 类型定义位于 `shared/types.ts`（`server` 和 `client` 均可直接相对导入 `../../shared/types`）。
后端监听 `http://0.0.0.0:3001`，前端 Vite 开发服务器监听 `5173` 并通过 `/api` 代理到 `http://127.0.0.1:3001`。

## 1. 数据库（Node 24 内置 `node:sqlite`）
- 数据文件路径：`server/data/purr-island.sqlite`（自动创建目录与表，自动幂等 Seed 小学一年级上学期中后期→一下衔接内置题库、默认 4 类题源、默认宠物“小狸”状态、默认家长设置）。
- 4 个默认预置题源（`question_sources`）：
  1. `src_builtin_g1`: `type="builtin"`, name=`"内置·小学一年级同步题库"`, enabled=`true`, weight=`70`
  2. `src_custom_parent`: `type="custom"`, name=`"家长自定义与导入题库"`, enabled=`true`, weight=`100`
  3. `src_ai_dynamic`: `type="ai"`, name=`"AI 智能动态出题"`, enabled=`false`, weight=`80`
  4. `src_external_demo`: `type="external_url"`, name=`"外部题库 URL 订阅"`, enabled=`false`, weight=`60`, config=`{ externalUrl: "http://127.0.0.1:3001/api/demo-external-feed" }`

## 2. 儿童游戏端 API
- `GET /api/health` -> `{ ok: true, name: "小狸的呼噜岛", db: "sqlite" }`
- `GET /api/game/bootstrap` -> `GameBootstrapResponse`
- `GET /api/game/next-question?subject=math|chinese|english&mode=normal|review` -> `NextQuestionResponse`
  - 选题策略：
    - 若当日已达该学科上限且 `mode !== 'review'`，返回 `reachedDailyLimit: true, question: null`
    - `mode === 'review'` 时优先抽取 `mistakes` 中 `mastered = 0` 的错题
    - 普通模式：25% 概率穿插未掌握错题（柔和复现），否则按各启用且支持该学科的 `question_sources` 权重加权抽题，优先匹配当前 `activeStages[subject]`，并尽量避开最近刚答对的题目
- `POST /api/game/answer` (`AnswerSubmitRequest`) -> `AnswerSubmitResponse`
  - 答对：奖励金币（首次答对 +12 金币、+15 亲密度、+6 心情；提示后答对 +6 金币、+8 亲密度、+3 心情），递增 `gardenGrowth`（语文）或 `harborLights`（英语），记录 `answer_logs`，若是错题则标记 `mastered = 1`；若开启 `adaptiveDifficulty`，连续 5 题首次答对自动升阶（最高 4 阶）。
  - 答错：不扣金币、不刺眼报错，返回温和的 `catMessage` 与 `hint`；记录或累加 `mistakes`；若开启 `adaptiveDifficulty` 且连续 2 题答错自动降阶（最低 1 阶）。
- `POST /api/game/pet/interact` (`{ action: 'pet' | 'feather_wand' | 'yarn_ball' | 'feed', snackId?: SnackId }`) -> `{ pet: PetState, catMessage: string }`
- `POST /api/game/shop/buy` (`{ itemId: string }`) -> `{ pet: PetState, message: string }`
- `POST /api/game/pet/equip` (`{ accessoryId: AccessoryId }`) -> `{ pet: PetState }`
- `POST /api/game/island/toggle-decor` (`{ decorId: DecorId }`) -> `{ pet: PetState }`
- `POST /api/tts/speak` (`{ text: string, lang: 'zh-CN' | 'en-US' }`) -> 若 `ttsMode === 'ai_tts'` 且已配置 `apiKey`，调用 OpenAI 兼容 `/audio/speech` 返回 `audio/mpeg`；否则返回 HTTP 501 `{ fallback: 'browser', message: '未配置云端 TTS，使用浏览器语音' }`

## 3. 家长管理后台 API
- `POST /api/admin/verify-gate` (`{ pin?: string }`) -> `{ ok: boolean, message?: string }`（默认 PIN 为 `1234`，也允许前端进行大人乘法门禁后直接放行）
- `GET /api/admin/settings` -> `ParentSettings & { catName: string }`
- `PUT /api/admin/settings` (`Partial<ParentSettings> & { catName?: string }`) -> `ParentSettings & { catName: string }`
- `GET /api/admin/stats` -> `LearningStatsResponse`
- `POST /api/admin/mistakes/:id/master` (`{ mastered: boolean }`) -> `{ ok: true }`
- `GET /api/admin/sources` -> `QuestionSource[]`
- `POST /api/admin/sources` -> `QuestionSource`
- `PUT /api/admin/sources/:id` -> `QuestionSource`
- `DELETE /api/admin/sources/:id` -> `{ ok: true }`
- `GET /api/admin/questions?subject=&stage=&sourceId=&search=&approved=&limit=100` -> `{ items: QuestionItem[], total: number }`
- `POST /api/admin/questions` -> `QuestionItem`
- `PUT /api/admin/questions/:id` -> `QuestionItem`
- `DELETE /api/admin/questions/:id` -> `{ ok: true }`
- `POST /api/admin/questions/import` (`ImportQuestionsRequest`) -> `ImportQuestionsResponse`
- `GET /api/admin/questions/template?format=csv|json` -> 模板文本/JSON（`Content-Disposition` 附件或纯文本）
- `POST /api/admin/sources/:id/ai-generate` (`AiGenerateRequest`) -> `AiGenerateResponse`
- `POST /api/admin/sources/:id/sync-external` -> `ExternalSyncResponse`
- `GET /api/demo-external-feed` -> `{ name: string, questions: Array<...> }`（内置 9 道额外一年级语数英示范题，方便家长一键测试外部题库 URL 同步）

## 4. 3D 模型与节点约定（`client/public/models/`）
- `tabby_cat.glb`：分组节点 `cat_body`, `cat_head`, `cat_head/ear_l`, `cat_head/ear_r`, `cat_leg_fl`, `cat_leg_fr`, `cat_leg_bl`, `cat_leg_br`, `cat_tail`, `acc_scarf`, `acc_bow`, `acc_hat`（Sculta Z-up 导出为 glTF Y-up，正面朝 `+Z`）
- `purr_island.glb`：分组节点 `island_terrain`, `cat_house`, `cat_nest`, `island_nature`（草坪高度 Y≈0.75，沙滩高度 Y≈0.30，主屋山顶 Y≈1.35）
- `dock_math.glb`：分组节点 `dock_base`, `dock_lantern`, `dock_props`, `chest_base`, `chest_lid`（放置在岛屿左侧海岸，如 `(-5.2, 0.0, 1.4)`）
- `fish.glb`：分组节点 `fish`（可克隆 3 条在码头附近水面游动）
- `garden_chinese.glb`：分组节点 `pavilion`, `garden_bed`, `garden_crops`（放置在岛屿右侧草坪，如 `(3.6, 0.74, -0.8)`）
- `harbor_english.glb`：分组节点 `lighthouse`, `postbox`, `sailboat`（放置在岛屿右前海湾，如 `(3.8, 0.25, 3.0)`）
- 商店可放置 3D 装饰：`decor_cat_tree.glb`, `decor_umbrella.glb`, `decor_lantern.glb`, `decor_bowl.glb`
