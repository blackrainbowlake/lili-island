export type Subject = 'math' | 'chinese' | 'english';

export type Stage = 1 | 2 | 3 | 4;

export type QuestionSourceType = 'builtin' | 'custom' | 'ai' | 'external_url';

export type QuestionType =
  | 'fish_catch'
  | 'chest_open'
  | 'pinyin_match'
  | 'hanzi_pick'
  | 'poem_fill'
  | 'phonics'
  | 'word_pic'
  | 'dialogue'
  | 'choice';

export type AccessoryId = 'none' | 'acc_scarf' | 'acc_bow' | 'acc_hat';

export type DecorId = 'decor_cat_tree' | 'decor_umbrella' | 'decor_lantern' | 'decor_bowl';

export type SnackId = 'dried_fish' | 'cat_can' | 'catnip_treat';

export type TtsMode = 'browser' | 'ai_tts';

export type QuestionPace = 'fast' | 'medium' | 'think';

export type ArcadeGameId = 'fishing' | 'lilypad_bridge' | 'snack_merge' | 'fish_defense';

export type CompanionId = 'crab_buddy' | 'seagull_buddy' | 'turtle_buddy' | 'starfish_buddy';

export interface VisualCue {
  kind: 'rods' | 'clock' | 'shape' | 'emoji_card' | 'pinyin' | 'poem' | 'phonics' | 'ten_frame';
  data: Record<string, string | number | boolean | string[]>;
}

export interface QuestionOption {
  id: string;
  label: string;
  sublabel?: string;
  emoji?: string;
  audioText?: string;
}

export interface QuestionItem {
  id: string;
  subject: Subject;
  stage: Stage;
  questionType: QuestionType;
  prompt: string;
  audioText: string;
  audioLang: 'zh-CN' | 'en-US';
  options: QuestionOption[];
  answer: string; // matches option.id
  hint: string;
  explanation?: string;
  knowledgeTag: string;
  pace?: QuestionPace;
  visualCue?: VisualCue | null;
  sourceId: string;
  sourceType?: QuestionSourceType;
  sourceName?: string;
  approved: boolean;
  createdAt: string;
}

export interface QuestionSource {
  id: string;
  name: string;
  type: QuestionSourceType;
  subjects: Subject[];
  enabled: boolean;
  weight: number; // 1..100
  config: {
    baseUrl?: string;
    apiKey?: string;
    model?: string;
    providerFormat?: 'openai' | 'gemini';
    autoApprove?: boolean;
    externalUrl?: string;
    headersJson?: string;
  };
  questionCount?: number;
  lastSyncedAt?: string | null;
  createdAt: string;
}

export interface PetState {
  catName: string;
  hunger: number; // 0..100
  mood: number; // 0..100
  intimacy: number; // 0..9999
  level: number;
  coins: number;
  activeAccessory: AccessoryId;
  ownedAccessories: AccessoryId[];
  ownedDecors: DecorId[];
  placedDecors: DecorId[];
  snacks: Record<SnackId, number>;
  streakDays: number;
  totalCorrect: number;
  gardenGrowth: number; // 0..6 visible crop blooms
  harborLights: number; // 0..6 harbor glow level
  mysteryEggs?: number; // unhatched eggs waiting or incubating
  eggProgress?: number; // 0..5 correct answers toward next hatch
  companions?: CompanionId[]; // unlocked island companions
  activeCompanion?: CompanionId | null;
}

export interface EggHatchEvent {
  eggProgress: number;
  eggTarget: number;
  hatchedCompanion?: CompanionId;
  bonusSnack?: SnackId;
  message?: string;
}

export interface ArcadeChestRequest {
  gameId: ArcadeGameId;
  subject: Subject;
  score?: number;
  perfectStreak?: number;
}

export interface ArcadeChestResponse {
  coins: number;
  intimacy: number;
  eggsAwarded: number;
  bonusSnack?: SnackId;
  message: string;
  pet: PetState;
}

export interface ShopCatalogItem {
  id: string;
  category: 'snack' | 'accessory' | 'decor';
  name: string;
  description: string;
  price: number;
  emoji: string;
  hungerBoost?: number;
  moodBoost?: number;
  intimacyBoost?: number;
}

export interface ParentSettings {
  pinCode: string; // 4-digit PIN (also supports multiplication challenge fallback)
  dailyLimits: Record<Subject, number>;
  activeStages: Record<Subject, Stage>;
  adaptiveDifficulty: boolean;
  ttsMode: TtsMode;
  ttsRate: number; // 0.6..1.3
  aiTtsConfig: {
    baseUrl: string;
    apiKey: string;
    model: string;
    voiceZh: string;
    voiceEn: string;
  };
  gradeProfile: string; // e.g. "小学一年级上（第3个月）"
}

export interface SubjectDailyProgress {
  subject: Subject;
  completedToday: number;
  correctToday: number;
  limit: number;
  remaining: number;
  reachedLimit: boolean;
  activeStage: Stage;
  pendingMistakes: number;
}

export interface GameBootstrapResponse {
  pet: PetState;
  settings: Omit<ParentSettings, 'pinCode'> & { hasCustomPin: boolean };
  dailyProgress: Record<Subject, SubjectDailyProgress>;
  shopCatalog: ShopCatalogItem[];
  todayGoalText: string;
}

export interface NextQuestionResponse {
  question: QuestionItem | null;
  isReviewMistake: boolean;
  reachedDailyLimit: boolean;
  remainingToday: number;
  activeStage: Stage;
  catPrompt: string;
}

export interface AnswerSubmitRequest {
  questionId: string;
  selectedOptionId: string;
  attemptNumber: number; // 1 = first try, 2+ = retry after hint
  isReviewMistake?: boolean;
}

export interface AnswerSubmitResponse {
  correct: boolean;
  correctOptionId: string;
  catMessage: string;
  hint?: string;
  explanation?: string;
  rewards: {
    coins: number;
    intimacy: number;
    mood: number;
  };
  stageChanged?: {
    subject: Subject;
    previousStage: Stage;
    newStage: Stage;
    reason: 'level_up' | 'gentle_down';
  } | null;
  pet: PetState;
  dailyProgress: Record<Subject, SubjectDailyProgress>;
  eggEvent?: EggHatchEvent | null;
}

export interface MistakeRecord {
  id: number;
  questionId: string;
  subject: Subject;
  stage: Stage;
  prompt: string;
  knowledgeTag: string;
  wrongCount: number;
  mastered: boolean;
  lastWrongAt: string;
}

export interface LearningStatsResponse {
  summary: {
    totalAttempts: number;
    totalCorrect: number;
    overallAccuracy: number;
    todayTotal: number;
    unmasteredMistakes: number;
  };
  bySubject: Record<
    Subject,
    {
      attempts: number;
      correct: number;
      accuracy: number;
      todayCount: number;
      limit: number;
      activeStage: Stage;
      weakTags: Array<{ tag: string; wrongCount: number }>;
    }
  >;
  recentDays: Array<{
    date: string;
    math: number;
    chinese: number;
    english: number;
    accuracy: number;
  }>;
  mistakes: MistakeRecord[];
}

export interface AiGenerateRequest {
  sourceId: string;
  subject: Subject;
  stage: Stage;
  count: number;
  focusWeakPoints?: boolean;
  topicHint?: string;
  saveDirectly?: boolean;
}

export interface AiGenerateResponse {
  generated: QuestionItem[];
  savedCount: number;
  usedFallbackMock: boolean;
  message: string;
}

export interface ImportQuestionsRequest {
  sourceId?: string;
  format: 'json' | 'csv';
  payload: string;
}

export interface ImportQuestionsResponse {
  importedCount: number;
  skippedCount: number;
  errors: string[];
}

export interface ExternalSyncResponse {
  syncedCount: number;
  sourceName: string;
  url: string;
  message: string;
}
