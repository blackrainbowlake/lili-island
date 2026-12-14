import React, { useEffect, useState } from 'react';
import { Coins, X } from 'lucide-react';
import type {
  AccessoryId,
  DecorId,
  PetState,
  ShopCatalogItem,
  SnackId,
} from '../../../../shared/types';
import { api, ApiError } from '../../api';
import type { SoundEngine } from '../../audio/soundEngine';

export type ShopTab = 'snack' | 'accessory' | 'decor';

export interface ShopModalProps {
  pet: PetState;
  catalog: ShopCatalogItem[];
  sound: SoundEngine;
  onClose: () => void;
  onPetUpdate: (pet: PetState) => void;
  onToast: (message: string) => void;
}

type ItemMeta = { emoji: string; name: string; description: string; price: number };

const SNACK_META: Record<SnackId, ItemMeta> = {
  dried_fish: {
    emoji: '🐟',
    name: '香香小鱼干',
    description: '小狸最爱的酥脆小鱼干，一口一条。',
    price: 6,
  },
  cat_can: {
    emoji: '🥫',
    name: '鲜肉猫罐头',
    description: '香喷喷的猫罐头，饱食度加很多！',
    price: 10,
  },
  catnip_treat: {
    emoji: '🌿',
    name: '猫薄荷小点',
    description: '吃完会开心地打滚，心情up up！',
    price: 12,
  },
};

const ACCESSORY_META: Record<Exclude<AccessoryId, 'none'>, ItemMeta> = {
  acc_scarf: {
    emoji: '🧣',
    name: '小红领巾',
    description: '精神满满的一年级小学生专属。',
    price: 40,
  },
  acc_bow: {
    emoji: '🎀',
    name: '珊瑚蝴蝶结',
    description: '软软的珊瑚色蝴蝶结，超可爱。',
    price: 45,
  },
  acc_hat: {
    emoji: '👒',
    name: '阳光草帽',
    description: '在海边晒太阳也不怕热啦。',
    price: 50,
  },
};

const DECOR_META: Record<DecorId, ItemMeta> = {
  decor_cat_tree: {
    emoji: '🏰',
    name: '三层猫爬架',
    description: '小狸可以在上面爬高、磨爪、打盹。',
    price: 60,
  },
  decor_umbrella: {
    emoji: '⛱️',
    name: '沙滩太阳伞',
    description: '条纹遮阳伞，摆在海边最有度假感。',
    price: 55,
  },
  decor_lantern: {
    emoji: '🏮',
    name: '暖光小路灯',
    description: '傍晚会亮起暖暖的橘色灯光。',
    price: 45,
  },
  decor_bowl: {
    emoji: '🥣',
    name: '猫碗食盆',
    description: '装满小饼干和清水，随时补充能量。',
    price: 35,
  },
};

const ACCESSORY_ORDER: Array<Exclude<AccessoryId, 'none'>> = ['acc_scarf', 'acc_bow', 'acc_hat'];
const DECOR_ORDER: DecorId[] = [
  'decor_cat_tree',
  'decor_umbrella',
  'decor_lantern',
  'decor_bowl',
];
const SNACK_ORDER: SnackId[] = ['dried_fish', 'cat_can', 'catnip_treat'];

function catalogPrice(catalog: ShopCatalogItem[], id: string, fallback: number): number {
  return catalog.find((item) => item.id === id)?.price ?? fallback;
}

function describeError(caught: unknown): string {
  if (caught instanceof ApiError) return caught.message;
  return '小狸的商店刚刚关门了一下，再试一次吧～';
}

export const ShopModal: React.FC<ShopModalProps> = ({
  pet,
  catalog,
  sound,
  onClose,
  onPetUpdate,
  onToast,
}) => {
  const [tab, setTab] = useState<ShopTab>('snack');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  const announce = (text: string) => {
    setMessage(text);
    onToast(text);
  };

  const switchTab = (next: ShopTab) => {
    sound.playClick();
    setTab(next);
    setMessage(null);
  };

  /* -------------------------- snacks -------------------------- */
  const buyAndFeed = async (snackId: SnackId) => {
    if (busyId) return;
    const price = catalogPrice(catalog, snackId, SNACK_META[snackId].price);
    if (pet.coins < price) {
      sound.playGentleHint();
      announce('金币还不够呢，去码头答对几道题就能赚金币啦～');
      return;
    }
    setBusyId(snackId);
    try {
      const purchase = await api.buyItem(snackId);
      let latest = purchase.pet;
      if ((latest.snacks[snackId] ?? 0) > 0) {
        const feeding = await api.interactPet('feed', snackId);
        latest = feeding.pet;
        sound.playMeow();
        sound.playCoin();
        onPetUpdate(latest);
        announce(feeding.catMessage || '小狸吃得呼噜呼噜，好满足～');
      } else {
        onPetUpdate(latest);
        sound.playCoin();
        announce(purchase.message || '零食已经放进小狸的零食罐啦！');
      }
    } catch (caught) {
      sound.playGentleHint();
      announce(describeError(caught));
    } finally {
      setBusyId(null);
    }
  };

  /* ------------------------ accessories ----------------------- */
  const chooseAccessory = async (accessoryId: AccessoryId) => {
    if (busyId) return;
    const price =
      accessoryId === 'none' ? 0 : catalogPrice(catalog, accessoryId, ACCESSORY_META[accessoryId].price);
    const owned = accessoryId === 'none' || pet.ownedAccessories.includes(accessoryId);

    setBusyId(accessoryId);
    try {
      let latest = pet;
      if (!owned) {
        if (pet.coins < price) {
          sound.playGentleHint();
          announce('还差一点点金币，先去完成今日小目标吧～');
          return;
        }
        const purchase = await api.buyItem(accessoryId);
        latest = purchase.pet;
        sound.playCoin();
      }
      const equipped = await api.equipAccessory(accessoryId);
      latest = equipped.pet;
      onPetUpdate(latest);
      sound.playClick();
      announce(
        accessoryId === 'none'
          ? '小狸把配饰收进衣柜啦～'
          : `小狸戴上${ACCESSORY_META[accessoryId].name}啦，转个圈给你看！`,
      );
    } catch (caught) {
      sound.playGentleHint();
      announce(describeError(caught));
    } finally {
      setBusyId(null);
    }
  };

  /* --------------------------- decors ------------------------- */
  const toggleDecor = async (decorId: DecorId) => {
    if (busyId) return;
    const price = catalogPrice(catalog, decorId, DECOR_META[decorId].price);
    const owned = pet.ownedDecors.includes(decorId);
    const placed = pet.placedDecors.includes(decorId);

    setBusyId(decorId);
    try {
      let latest = pet;
      if (!owned) {
        if (pet.coins < price) {
          sound.playGentleHint();
          announce('金币还不够呢，先去数学码头钓几条鱼赚金币吧～');
          return;
        }
        const purchase = await api.buyItem(decorId);
        latest = purchase.pet;
        sound.playCoin();
        onPetUpdate(latest);
      }

      if (!latest.placedDecors.includes(decorId)) {
        const toggled = await api.toggleDecor(decorId);
        latest = toggled.pet;
        sound.playSuccess();
        announce(`把${DECOR_META[decorId].name}摆到小岛上啦！快看看～`);
      } else {
        const toggled = await api.toggleDecor(decorId);
        latest = toggled.pet;
        sound.playClick();
        announce(`${DECOR_META[decorId].name}收进小仓库啦～`);
      }
      onPetUpdate(latest);
    } catch (caught) {
      sound.playGentleHint();
      announce(describeError(caught));
    } finally {
      setBusyId(null);
    }
  };

  /* --------------------------- render ------------------------- */
  const renderSnacks = () => (
    <div className="shop-grid">
      {SNACK_ORDER.map((snackId) => {
        const meta = SNACK_META[snackId];
        const price = catalogPrice(catalog, snackId, meta.price);
        const owned = pet.snacks[snackId] ?? 0;
        const busy = busyId === snackId;
        return (
          <article className="shop-card shop-snack" key={snackId}>
            <div className="shop-card-emoji" aria-hidden="true">
              {meta.emoji}
            </div>
            <div className="shop-card-body">
              <h4>{meta.name}</h4>
              <p>{meta.description}</p>
              <div className="shop-card-meta">
                <span className="shop-owned">零食罐里还有 {owned}</span>
                <span className="shop-price">
                  <Coins size={14} /> {price}
                </span>
              </div>
            </div>
            <button
              type="button"
              className="shop-buy-btn"
              disabled={Boolean(busyId)}
              onClick={() => void buyAndFeed(snackId)}
            >
              {busy ? '正在喂…' : `买下并喂小狸 (${price})`}
            </button>
          </article>
        );
      })}
    </div>
  );

  const renderAccessories = () => (
    <>
      <p className="shop-lead">点一下就能在小狸身上试穿，立刻出现在 3D 小岛上！</p>
      <div className="shop-grid shop-grid-small">
        <button
          type="button"
          className={`shop-card shop-accessory ${pet.activeAccessory === 'none' ? 'is-active' : ''}`}
          onClick={() => void chooseAccessory('none')}
          disabled={Boolean(busyId)}
        >
          <div className="shop-card-emoji plain" aria-hidden="true">
            🐱
          </div>
          <div className="shop-card-body">
            <h4>不戴配饰</h4>
            <p>让小狸露出原本的花纹。</p>
          </div>
          <span className="shop-state-chip">
            {pet.activeAccessory === 'none' ? '正在佩戴' : '换回素颜'}
          </span>
        </button>

        {ACCESSORY_ORDER.map((accessoryId) => {
          const meta = ACCESSORY_META[accessoryId];
          const price = catalogPrice(catalog, accessoryId, meta.price);
          const owned = pet.ownedAccessories.includes(accessoryId);
          const active = pet.activeAccessory === accessoryId;
          const busy = busyId === accessoryId;
          return (
            <button
              type="button"
              key={accessoryId}
              className={`shop-card shop-accessory ${active ? 'is-active' : ''}`}
              onClick={() => void chooseAccessory(accessoryId)}
              disabled={Boolean(busyId)}
            >
              <div className="shop-card-emoji" aria-hidden="true">
                {meta.emoji}
              </div>
              <div className="shop-card-body">
                <h4>{meta.name}</h4>
                <p>{meta.description}</p>
                <div className="shop-card-meta">
                  <span className={`shop-owned ${owned ? 'is-owned' : ''}`}>
                    {owned ? '已拥有' : busy ? '正在购买…' : '未拥有'}
                  </span>
                  {!owned && (
                    <span className="shop-price">
                      <Coins size={14} /> {price}
                    </span>
                  )}
                </div>
              </div>
              <span className={`shop-state-chip ${active ? 'active' : ''}`}>
                {active ? '正在佩戴' : owned ? '点击试穿' : '点击购买'}
              </span>
            </button>
          );
        })}
      </div>
    </>
  );

  const renderDecors = () => (
    <>
      <p className="shop-lead">买下的装扮会变成 3D 摆件，随时可以摆出来或收起来。</p>
      <div className="shop-grid shop-grid-small">
        {DECOR_ORDER.map((decorId) => {
          const meta = DECOR_META[decorId];
          const price = catalogPrice(catalog, decorId, meta.price);
          const owned = pet.ownedDecors.includes(decorId);
          const placed = pet.placedDecors.includes(decorId);
          const busy = busyId === decorId;
          return (
            <article className={`shop-card shop-decor ${placed ? 'is-placed' : ''}`} key={decorId}>
              <div className="shop-card-emoji" aria-hidden="true">
                {meta.emoji}
              </div>
              <div className="shop-card-body">
                <h4>{meta.name}</h4>
                <p>{meta.description}</p>
                <div className="shop-card-meta">
                  <span className={`shop-owned ${owned ? 'is-owned' : ''}`}>
                    {owned ? (placed ? '正在小岛上' : '已拥有') : '未拥有'}
                  </span>
                  {!owned && (
                    <span className="shop-price">
                      <Coins size={14} /> {price}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                className={`shop-buy-btn ${placed ? 'ghost' : ''}`}
                disabled={Boolean(busyId)}
                onClick={() => void toggleDecor(decorId)}
              >
                {busy
                  ? '正在搬动…'
                  : !owned
                    ? `买下并摆出来 (${price})`
                    : placed
                      ? '收进小仓库'
                      : '摆在小岛上'}
              </button>
            </article>
          );
        })}
      </div>
    </>
  );

  return (
    <div className="game-modal-backdrop" role="dialog" aria-modal="true" aria-label="小狸商店">
      <div className="shop-modal">
        <header className="shop-head">
          <div className="shop-title">
            <span className="shop-title-emoji" aria-hidden="true">
              🛍️
            </span>
            <div>
              <h2>小狸商店</h2>
              <p>用学习赚来的金币，把小岛变得更可爱</p>
            </div>
          </div>
          <div className="shop-head-right">
            <span className="shop-wallet">
              <Coins size={18} strokeWidth={2.6} />
              {pet.coins}
            </span>
            <button type="button" className="shop-close" onClick={onClose} aria-label="关闭商店">
              <X size={22} />
            </button>
          </div>
        </header>

        <div className="shop-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'snack'}
            className={`shop-tab ${tab === 'snack' ? 'active' : ''}`}
            onClick={() => switchTab('snack')}
          >
            🍤 小狸零食铺
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'accessory'}
            className={`shop-tab ${tab === 'accessory' ? 'active' : ''}`}
            onClick={() => switchTab('accessory')}
          >
            🎀 小狸换装间
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'decor'}
            className={`shop-tab ${tab === 'decor' ? 'active' : ''}`}
            onClick={() => switchTab('decor')}
          >
            🏝️ 岛屿装扮店
          </button>
        </div>

        <div className="shop-body">
          {message && <div className="shop-message">{message}</div>}
          {tab === 'snack' && renderSnacks()}
          {tab === 'accessory' && renderAccessories()}
          {tab === 'decor' && renderDecors()}
        </div>
      </div>
    </div>
  );
};

export default ShopModal;
