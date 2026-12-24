import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AccessoryId,
  AnswerSubmitResponse,
  ArcadeGameId,
  CompanionId,
  GameBootstrapResponse,
  PetState,
  SnackId,
  Subject,
} from '../../shared/types';
import { api, ApiError } from './api';
import { soundEngine } from './audio/soundEngine';
import { PurrIslandScene } from './scene/PurrIslandScene';
import type { ReactionKind, SceneFocus, SceneReaction } from './scene/PurrIslandScene';
import { MathFishingScene } from './scene/MathFishingScene';
import { CozyRoomScene } from './scene/CozyRoomScene';
import { KidHud, PetInteractBar } from './components/game/PetInteractBar';
import type { PetAction } from './components/game/PetInteractBar';
import { LearningModal } from './components/game/LearningModal';
import type { LearningMode } from './components/game/LearningModal';
import { ShopModal } from './components/game/ShopModal';
import { VoicePickerModal } from './components/game/VoicePickerModal';
import { ArcadeHubModal } from './components/game/ArcadeHubModal';
import { LilypadBridgeGame } from './components/arcade/LilypadBridgeGame';
import { SnackMergeGame } from './components/arcade/SnackMergeGame';
import { FishDefenseGame } from './components/arcade/FishDefenseGame';
import { ParentAdminModal } from './admin/ParentAdminModal';
import './styles/arcadeCommon.css';

interface LearningSession {
  subject: Subject;
  mode: LearningMode;
}

interface ArcadeSession {
  gameId: ArcadeGameId;
  subject: Subject;
}

export const App: React.FC = () => {
  const [bootstrap, setBootstrap] = useState<GameBootstrapResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [focus, setFocus] = useState<SceneFocus>('overview');
  const [focusVersion, setFocusVersion] = useState(0);
  const [reaction, setReaction] = useState<SceneReaction | null>(null);
  const [learning, setLearning] = useState<LearningSession | null>(null);
  const [arcadeHubOpen, setArcadeHubOpen] = useState(false);
  const [arcadeSession, setArcadeSession] = useState<ArcadeSession | null>(null);
  const [roomOpen, setRoomOpen] = useState(false);
  const [shopOpen, setShopOpen] = useState(false);
  const [voicePickerOpen, setVoicePickerOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [toast, setToast] = useState<string | null>(null);

  const reactionId = useRef(0);
  const toastTimer = useRef<number | null>(null);
  const launchTimer = useRef<number | null>(null);
  const bootstrapRef = useRef<GameBootstrapResponse | null>(null);

  bootstrapRef.current = bootstrap;

  const showToast = useCallback((text: string) => {
    setToast(text);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const loadBootstrap = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await api.getBootstrap();
      setBootstrap(data);
      setLoadError(null);
      soundEngine.configure({
        ttsMode: data.settings.ttsMode,
        ttsRate: data.settings.ttsRate,
      });
    } catch (caught) {
      const message =
        caught instanceof ApiError
          ? caught.message
          : '呼噜岛暂时联系不上，请稍后再试。';
      if (!silent) setLoadError(message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  // Unlock Web Audio / speech synthesis on the first tap (iOS requirement).
  useEffect(() => {
    const unlock = () => soundEngine.unlock();
    window.addEventListener('pointerdown', unlock, { once: true, capture: true });
    return () => window.removeEventListener('pointerdown', unlock, true);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
      if (launchTimer.current) window.clearTimeout(launchTimer.current);
      soundEngine.stopSpeaking();
    };
  }, []);

  const updatePet = useCallback((pet: PetState) => {
    setBootstrap((previous) => (previous ? { ...previous, pet } : previous));
  }, []);

  const triggerReaction = useCallback((kind: ReactionKind) => {
    reactionId.current += 1;
    setReaction({ id: reactionId.current, kind });
  }, []);

  /* ---------------------------- learning ---------------------------- */

  const handleAnswered = useCallback((result: AnswerSubmitResponse) => {
    setBootstrap((previous) =>
      previous
        ? { ...previous, pet: result.pet, dailyProgress: result.dailyProgress }
        : previous,
    );
  }, []);

  const openLearning = useCallback((subject: Subject, mode: LearningMode = 'normal') => {
    setFocus(subject);
    setLearning({ subject, mode });
  }, []);

  const closeLearning = useCallback(() => {
    setLearning(null);
    setFocus('overview');
    void loadBootstrap(true);
  }, [loadBootstrap]);

  const switchMode = useCallback((mode: LearningMode) => {
    setLearning((previous) => (previous ? { ...previous, mode } : previous));
  }, []);

  const handleLaunchArcade = useCallback((gameId: ArcadeGameId, subject: Subject) => {
    setArcadeHubOpen(false);
    if (gameId === 'fishing') {
      setArcadeSession(null);
      setFocus('math');
      setLearning({ subject: 'math', mode: 'normal' });
      return;
    }
    setLearning(null);
    setArcadeSession({ gameId, subject });
  }, []);

  const closeArcade = useCallback(() => {
    setArcadeSession(null);
    setFocus('overview');
    void loadBootstrap(true);
  }, [loadBootstrap]);

  const backToArcadeHub = useCallback(() => {
    setArcadeSession(null);
    setArcadeHubOpen(true);
    void loadBootstrap(true);
  }, [loadBootstrap]);

  const handleSelectCompanion = useCallback(
    async (companionId: CompanionId | null) => {
      try {
        const res = await api.selectCompanion(companionId);
        updatePet(res.pet);
        soundEngine.playCoin();
        showToast(companionId ? '新海岛小伙伴已经跟在小狸身边啦！' : '已让小伙伴先回海岛休息～');
      } catch (caught) {
        soundEngine.playGentleHint();
        showToast(caught instanceof ApiError ? caught.message : '切换小伙伴失败了～');
      }
    },
    [showToast, updatePet],
  );

  /* ----------------------------- pet -------------------------------- */

  const handlePetAction = useCallback(
    async (action: PetAction) => {
      const current = bootstrapRef.current;
      if (!current || busy) return;

      let snackId: SnackId | undefined;
      if (action === 'feed') {
        snackId = (Object.keys(current.pet.snacks) as SnackId[]).find(
          (key) => (current.pet.snacks[key] ?? 0) > 0,
        );
        if (!snackId) {
          soundEngine.playGentleHint();
          showToast('零食罐空空的，去商店给小狸买点好吃的吧～');
          setShopOpen(true);
          return;
        }
      }

      setBusy(true);
      try {
        const response = await api.interactPet(action, snackId);
        updatePet(response.pet);
        triggerReaction(action);
        if (action === 'pet') soundEngine.playPurr();
        if (action === 'feed') {
          soundEngine.playMeow();
          soundEngine.playCoin();
        }
        if (action === 'feather_wand' || action === 'yarn_ball') {
          soundEngine.playMeow();
        }
        if (response.catMessage) {
          showToast(response.catMessage);
          soundEngine.speak(response.catMessage, 'zh-CN');
        }
      } catch (caught) {
        soundEngine.playGentleHint();
        showToast(
          caught instanceof ApiError ? caught.message : '小狸刚刚躲起来了，再点一次吧～',
        );
      } finally {
        setBusy(false);
      }
    },
    [busy, showToast, triggerReaction, updatePet],
  );

  const handleEquipAccessory = useCallback(
    async (accessoryId: AccessoryId) => {
      try {
        const response = await api.equipAccessory(accessoryId);
        updatePet(response.pet);
        soundEngine.playCoin();
      } catch (caught) {
        soundEngine.playGentleHint();
        showToast(caught instanceof ApiError ? caught.message : '换装失败了，再试一次吧～');
      }
    },
    [showToast, updatePet],
  );

  /* --------------------------- landmarks ---------------------------- */

  const handleLandmarkClick = useCallback(
    (target: SceneFocus) => {
      soundEngine.unlock();
      soundEngine.playClick();
      setFocus(target);

      if (target === 'cat') {
        void handlePetAction('pet');
        return;
      }

      if (target === 'room') {
        if (launchTimer.current) window.clearTimeout(launchTimer.current);
        launchTimer.current = window.setTimeout(() => {
          setRoomOpen(true);
        }, 320);
        return;
      }

      if (target === 'shop') {
        if (launchTimer.current) window.clearTimeout(launchTimer.current);
        launchTimer.current = window.setTimeout(() => {
          setShopOpen(true);
        }, 280);
        return;
      }

      const subject: Subject = target === 'math' ? 'math' : target === 'english' ? 'english' : 'chinese';
      if (launchTimer.current) window.clearTimeout(launchTimer.current);
      launchTimer.current = window.setTimeout(() => {
        openLearning(subject, 'normal');
      }, 320);
    },
    [handlePetAction, openLearning],
  );

  /* ----------------------------- shop ------------------------------- */

  const openShop = useCallback(() => {
    soundEngine.unlock();
    soundEngine.playClick();
    setShopOpen(true);
  }, []);

  /* ---------------------------- sound ------------------------------- */

  const toggleSound = useCallback(() => {
    setSoundOn((previous) => {
      const next = !previous;
      soundEngine.setEnabled(next);
      soundEngine.unlock();
      if (next) soundEngine.playClick();
      return next;
    });
  }, []);

  /* ---------------------------- admin ------------------------------- */

  const handleAdminDataChanged = useCallback(() => {
    void loadBootstrap(true);
    showToast('家长设置已经更新啦，小狸记住咯～');
  }, [loadBootstrap, showToast]);

  /* ---------------------------- render ------------------------------ */

  if (!bootstrap) {
    return (
      <div className="boot-screen">
        <div className="boot-card">
          <div className="boot-cat" aria-hidden="true">
            🐱
          </div>
          <h1>小狸的呼噜岛</h1>
          {loading && (
            <>
              <p>小狸正在跑过来，呼噜呼噜…</p>
              <div className="boot-dots" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
            </>
          )}
          {!loading && (
            <>
              <p className="boot-error-text">
                {loadError ?? '呼噜岛暂时联系不上，请稍后再试。'}
              </p>
              <p className="boot-hint">如果是在电脑上，请先启动后端：pnpm --dir server dev</p>
              <button type="button" className="pill-button primary big" onClick={() => void loadBootstrap()}>
                再试一次
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  if (arcadeSession) {
    const commonProps = {
      subject: arcadeSession.subject,
      pet: bootstrap.pet,
      progress: bootstrap.dailyProgress[arcadeSession.subject],
      sound: soundEngine,
      onClose: closeArcade,
      onBackToHub: backToArcadeHub,
      onAnswered: handleAnswered,
      onPetUpdate: updatePet,
    };
    return (
      <div className="app-shell">
        {arcadeSession.gameId === 'lilypad_bridge' && <LilypadBridgeGame {...commonProps} />}
        {arcadeSession.gameId === 'snack_merge' && <SnackMergeGame {...commonProps} />}
        {arcadeSession.gameId === 'fish_defense' && <FishDefenseGame {...commonProps} />}
      </div>
    );
  }

  if (learning && learning.subject === 'math') {
    return (
      <div className="app-shell">
        <MathFishingScene
          mode={learning.mode}
          pet={bootstrap.pet}
          progress={bootstrap.dailyProgress.math}
          sound={soundEngine}
          onClose={closeLearning}
          onAnswered={handleAnswered}
          onSwitchMode={switchMode}
        />
      </div>
    );
  }

  if (roomOpen) {
    return (
      <div className="app-shell">
        <CozyRoomScene
          pet={bootstrap.pet}
          sound={soundEngine}
          busy={busy}
          onPetAction={handlePetAction}
          onEquipAccessory={handleEquipAccessory}
          onOpenShop={openShop}
          onLaunchMath={() => {
            setRoomOpen(false);
            openLearning('math', 'normal');
          }}
          onClose={() => {
            setRoomOpen(false);
            setFocus('overview');
            void loadBootstrap(true);
          }}
        />
        {shopOpen && (
          <ShopModal
            pet={bootstrap.pet}
            catalog={bootstrap.shopCatalog}
            sound={soundEngine}
            onClose={() => {
              setShopOpen(false);
              void loadBootstrap(true);
            }}
            onPetUpdate={updatePet}
            onToast={showToast}
          />
        )}
      </div>
    );
  }

  return (
    <div className="app-shell">
      <PurrIslandScene
        pet={bootstrap.pet}
        focus={focus}
        focusVersion={focusVersion}
        reaction={reaction}
        onLandmarkClick={handleLandmarkClick}
      />

      <div className="ui-layer">
        <KidHud
          pet={bootstrap.pet}
          dailyProgress={bootstrap.dailyProgress}
          todayGoalText={bootstrap.todayGoalText}
          soundOn={soundOn}
          onToggleSound={toggleSound}
          onOpenVoicePicker={() => {
            soundEngine.unlock();
            soundEngine.playClick();
            setVoicePickerOpen(true);
          }}
          onOpenAdmin={() => setAdminOpen(true)}
        />

        <button
          type="button"
          className="arcade-launch-btn"
          onClick={() => {
            soundEngine.unlock();
            soundEngine.playClick();
            setArcadeHubOpen(true);
          }}
          title="打开呼噜岛游乐场：搭荷叶桥 / 合成大猫罐头 / 保卫小鱼干"
        >
          🎪 游乐场
          {(bootstrap.pet.mysteryEggs ?? 0) > 0 && (
            <span className="arcade-egg-dot">🥚 {bootstrap.pet.mysteryEggs}</span>
          )}
        </button>

        <button
          type="button"
          className="enter-room-btn"
          onClick={() => {
            soundEngine.unlock();
            soundEngine.playClick();
            setRoomOpen(true);
          }}
          title="进入小朋友与小狸的温馨小屋"
        >
          🏡 进屋玩
        </button>

        <button
          type="button"
          className={`overview-btn ${focus === 'overview' ? 'active' : ''}`}
          onClick={() => {
            soundEngine.playClick();
            setFocus('overview');
            setFocusVersion((v) => v + 1);
          }}
          title="看看整座小岛"
        >
          🧭 看全岛
        </button>

        <PetInteractBar
          pet={bootstrap.pet}
          dailyProgress={bootstrap.dailyProgress}
          busy={busy}
          onLaunch={(subject) => openLearning(subject, 'normal')}
          onReview={(subject) => openLearning(subject, 'review')}
          onPetAction={(action) => void handlePetAction(action)}
          onOpenShop={openShop}
        />
      </div>

      {toast && (
        <div className="toast" role="status">
          <span className="toast-cat" aria-hidden="true">
            🐱
          </span>
          <span>{toast}</span>
        </div>
      )}

      {learning && learning.subject !== 'math' && (
        <LearningModal
          subject={learning.subject}
          mode={learning.mode}
          pet={bootstrap.pet}
          progress={bootstrap.dailyProgress[learning.subject]}
          sound={soundEngine}
          onClose={closeLearning}
          onAnswered={handleAnswered}
          onCelebrate={() => triggerReaction('celebrate')}
          onSwitchMode={switchMode}
        />
      )}

      {shopOpen && (
        <ShopModal
          pet={bootstrap.pet}
          catalog={bootstrap.shopCatalog}
          sound={soundEngine}
          onClose={() => {
            setShopOpen(false);
            void loadBootstrap(true);
          }}
          onPetUpdate={updatePet}
          onToast={showToast}
        />
      )}

      {voicePickerOpen && (
        <VoicePickerModal
          onClose={() => setVoicePickerOpen(false)}
          onVoiceChanged={(msg) => showToast(msg)}
        />
      )}

      {arcadeHubOpen && (
        <ArcadeHubModal
          pet={bootstrap.pet}
          dailyProgress={bootstrap.dailyProgress}
          sound={soundEngine}
          onClose={() => setArcadeHubOpen(false)}
          onLaunchGame={handleLaunchArcade}
          onSelectCompanion={handleSelectCompanion}
        />
      )}

      {adminOpen && (
        <ParentAdminModal
          onClose={() => setAdminOpen(false)}
          onDataChanged={handleAdminDataChanged}
        />
      )}
    </div>
  );
};

export default App;
