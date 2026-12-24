import type {
  AccessoryId,
  AiGenerateRequest,
  AiGenerateResponse,
  AnswerSubmitRequest,
  AnswerSubmitResponse,
  ArcadeChestRequest,
  ArcadeChestResponse,
  CompanionId,
  DecorId,
  ExternalSyncResponse,
  GameBootstrapResponse,
  ImportQuestionsRequest,
  ImportQuestionsResponse,
  LearningStatsResponse,
  NextQuestionResponse,
  ParentSettings,
  PetState,
  QuestionItem,
  QuestionSource,
  ShopCatalogItem,
  SnackId,
  Stage,
  Subject,
} from '../../shared/types';

/* ------------------------------------------------------------------ */
/* Transport                                                           */
/* ------------------------------------------------------------------ */

export class ApiError extends Error {
  readonly status: number;
  readonly payload: unknown;

  constructor(message: string, status: number, payload: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

const JSON_HEADERS = { 'Content-Type': 'application/json' } as const;

async function parseError(res: Response): Promise<string> {
  try {
    const data: unknown = await res.json();
    if (data && typeof data === 'object') {
      const record = data as Record<string, unknown>;
      if (typeof record.message === 'string') return record.message;
      if (typeof record.error === 'string') return record.error;
    }
  } catch {
    /* ignore non-JSON error bodies */
  }
  return `请求失败（${res.status}）`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError('连不上呼噜岛服务器，请检查网络或稍后再试。', 0, null);
  }
  if (!res.ok) {
    throw new ApiError(await parseError(res), res.status, null);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

function get<T>(path: string): Promise<T> {
  return request<T>(path);
}

function send<T>(path: string, method: 'POST' | 'PUT' | 'DELETE', body?: unknown): Promise<T> {
  return request<T>(path, {
    method,
    headers: body === undefined ? undefined : JSON_HEADERS,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/* ------------------------------------------------------------------ */
/* Result shapes that are not part of the shared domain model          */
/* ------------------------------------------------------------------ */

export interface HealthResponse {
  ok: boolean;
  name: string;
  db: string;
}

export interface AdminSettings extends ParentSettings {
  catName: string;
}

export type AdminSettingsUpdate = Partial<ParentSettings> & { catName?: string };

export interface PetInteractResponse {
  pet: PetState;
  catMessage: string;
}

export interface ShopBuyResponse {
  pet: PetState;
  message: string;
}

export interface EquipAccessoryResponse {
  pet: PetState;
}

export interface ToggleDecorResponse {
  pet: PetState;
}

export interface OkResponse {
  ok: true;
}

export interface VerifyGateResponse {
  ok: boolean;
  message?: string;
}

export interface AdminQuestionsQuery {
  subject?: Subject | '';
  stage?: Stage | number | '';
  sourceId?: string;
  search?: string;
  approved?: boolean | '';
  limit?: number;
}

export interface AdminQuestionsResponse {
  items: QuestionItem[];
  total: number;
}

export type QuestionUpsertPayload = Omit<QuestionItem, 'id' | 'createdAt'> & {
  id?: string;
  createdAt?: string;
};

export interface TtsSpeakRequest {
  text: string;
  lang: 'zh-CN' | 'en-US';
}

export interface NeuralVoiceOption {
  id: string;
  name: string;
  tag: string;
  desc: string;
  emoji: string;
  lang: 'zh-CN' | 'en-US';
  sampleText: string;
}

export interface NeuralVoicesResponse {
  defaultZh: string;
  defaultEn: string;
  voices: NeuralVoiceOption[];
}

export interface CustomCatModelStatus {
  exists: boolean;
  sizeBytes: number;
  updatedAt: string | null;
}

/* ------------------------------------------------------------------ */
/* Child game endpoints                                                */
/* ------------------------------------------------------------------ */

export const api = {
  health(): Promise<HealthResponse> {
    return get<HealthResponse>('/api/health');
  },

  getBootstrap(): Promise<GameBootstrapResponse> {
    return get<GameBootstrapResponse>('/api/game/bootstrap');
  },

  getNextQuestion(
    subject: Subject,
    mode: 'normal' | 'review' = 'normal',
  ): Promise<NextQuestionResponse> {
    const params = new URLSearchParams({ subject, mode });
    return get<NextQuestionResponse>(`/api/game/next-question?${params.toString()}`);
  },

  submitAnswer(payload: AnswerSubmitRequest): Promise<AnswerSubmitResponse> {
    return send<AnswerSubmitResponse>('/api/game/answer', 'POST', payload);
  },

  interactPet(
    action: 'pet' | 'feather_wand' | 'yarn_ball' | 'feed',
    snackId?: SnackId,
  ): Promise<PetInteractResponse> {
    return send<PetInteractResponse>('/api/game/pet/interact', 'POST', {
      action,
      ...(snackId ? { snackId } : {}),
    });
  },

  buyItem(itemId: string): Promise<ShopBuyResponse> {
    return send<ShopBuyResponse>('/api/game/shop/buy', 'POST', { itemId });
  },

  equipAccessory(accessoryId: AccessoryId): Promise<EquipAccessoryResponse> {
    return send<EquipAccessoryResponse>('/api/game/pet/equip', 'POST', { accessoryId });
  },

  toggleDecor(decorId: DecorId): Promise<ToggleDecorResponse> {
    return send<ToggleDecorResponse>('/api/game/island/toggle-decor', 'POST', { decorId });
  },

  claimArcadeChest(payload: ArcadeChestRequest): Promise<ArcadeChestResponse> {
    return send<ArcadeChestResponse>('/api/game/arcade/claim-chest', 'POST', payload);
  },

  selectCompanion(companionId: CompanionId | null): Promise<{ pet: PetState }> {
    return send<{ pet: PetState }>('/api/game/pet/companion', 'POST', { companionId });
  },

  /**
   * Cloud TTS. Returns an audio Blob when the server has an AI TTS key,
   * or `null` when the server answers 501 / non-audio, so callers can fall
   * back to `window.speechSynthesis`.
   */
  async synthesizeSpeech(text: string, lang: 'zh-CN' | 'en-US'): Promise<Blob | null> {
    let res: Response;
    try {
      res = await fetch('/api/tts/speak', {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ text, lang } satisfies TtsSpeakRequest),
      });
    } catch {
      return null;
    }
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('audio')) return null;
    return res.blob();
  },

  getNeuralVoices(): Promise<NeuralVoicesResponse> {
    return get<NeuralVoicesResponse>('/api/tts/voices');
  },

  async synthesizeNeuralSpeech(
    text: string,
    lang: 'zh-CN' | 'en-US',
    voice?: string,
    rate?: number,
  ): Promise<Blob | null> {
    let res: Response;
    try {
      res = await fetch('/api/tts/neural', {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ text, lang, voice, rate }),
      });
    } catch {
      return null;
    }
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('audio')) return null;
    return res.blob();
  },
};

/* ------------------------------------------------------------------ */
/* Parent admin endpoints (reused by the parent back-office UI)        */
/* ------------------------------------------------------------------ */

export const adminApi = {
  verifyGate(pin?: string): Promise<VerifyGateResponse> {
    return send<VerifyGateResponse>('/api/admin/verify-gate', 'POST', pin ? { pin } : {});
  },

  getSettings(): Promise<AdminSettings> {
    return get<AdminSettings>('/api/admin/settings');
  },

  updateSettings(payload: AdminSettingsUpdate): Promise<AdminSettings> {
    return send<AdminSettings>('/api/admin/settings', 'PUT', payload);
  },

  getStats(): Promise<LearningStatsResponse> {
    return get<LearningStatsResponse>('/api/admin/stats');
  },

  setMistakeMastered(id: number, mastered: boolean): Promise<OkResponse> {
    return send<OkResponse>(`/api/admin/mistakes/${id}/master`, 'POST', { mastered });
  },

  listSources(): Promise<QuestionSource[]> {
    return get<QuestionSource[]>('/api/admin/sources');
  },

  createSource(payload: Partial<QuestionSource>): Promise<QuestionSource> {
    return send<QuestionSource>('/api/admin/sources', 'POST', payload);
  },

  updateSource(id: string, payload: Partial<QuestionSource>): Promise<QuestionSource> {
    return send<QuestionSource>(`/api/admin/sources/${encodeURIComponent(id)}`, 'PUT', payload);
  },

  deleteSource(id: string): Promise<OkResponse> {
    return send<OkResponse>(`/api/admin/sources/${encodeURIComponent(id)}`, 'DELETE');
  },

  listQuestions(query: AdminQuestionsQuery = {}): Promise<AdminQuestionsResponse> {
    const params = new URLSearchParams();
    if (query.subject) params.set('subject', query.subject);
    if (query.stage !== undefined && query.stage !== '') params.set('stage', String(query.stage));
    if (query.sourceId) params.set('sourceId', query.sourceId);
    if (query.search) params.set('search', query.search);
    if (query.approved !== undefined && query.approved !== '') {
      params.set('approved', String(query.approved));
    }
    params.set('limit', String(query.limit ?? 100));
    return get<AdminQuestionsResponse>(`/api/admin/questions?${params.toString()}`);
  },

  createQuestion(payload: QuestionUpsertPayload): Promise<QuestionItem> {
    return send<QuestionItem>('/api/admin/questions', 'POST', payload);
  },

  updateQuestion(id: string, payload: QuestionUpsertPayload): Promise<QuestionItem> {
    return send<QuestionItem>(`/api/admin/questions/${encodeURIComponent(id)}`, 'PUT', payload);
  },

  deleteQuestion(id: string): Promise<OkResponse> {
    return send<OkResponse>(`/api/admin/questions/${encodeURIComponent(id)}`, 'DELETE');
  },

  importQuestions(payload: ImportQuestionsRequest): Promise<ImportQuestionsResponse> {
    return send<ImportQuestionsResponse>('/api/admin/questions/import', 'POST', payload);
  },

  async getQuestionTemplate(format: 'csv' | 'json'): Promise<string> {
    const res = await fetch(`/api/admin/questions/template?format=${format}`);
    if (!res.ok) throw new ApiError(await parseError(res), res.status, null);
    return res.text();
  },

  aiGenerate(sourceId: string, payload: Omit<AiGenerateRequest, 'sourceId'>): Promise<AiGenerateResponse> {
    return send<AiGenerateResponse>(
      `/api/admin/sources/${encodeURIComponent(sourceId)}/ai-generate`,
      'POST',
      { ...payload, sourceId },
    );
  },

  syncExternal(sourceId: string): Promise<ExternalSyncResponse> {
    return send<ExternalSyncResponse>(
      `/api/admin/sources/${encodeURIComponent(sourceId)}/sync-external`,
      'POST',
    );
  },

  getCustomCatModel(): Promise<CustomCatModelStatus> {
    return get<CustomCatModelStatus>('/api/admin/custom-cat-model');
  },

  uploadCustomCatModel(dataBase64: string, filename?: string): Promise<CustomCatModelStatus> {
    return send<CustomCatModelStatus>('/api/admin/custom-cat-model', 'POST', {
      dataBase64,
      ...(filename ? { filename } : {}),
    });
  },

  deleteCustomCatModel(): Promise<CustomCatModelStatus> {
    return send<CustomCatModelStatus>('/api/admin/custom-cat-model', 'DELETE');
  },
};

export type ShopItem = ShopCatalogItem;
export type ApiClient = typeof api;
export type AdminApiClient = typeof adminApi;

export default api;
