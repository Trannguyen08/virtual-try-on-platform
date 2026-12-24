import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  POPULAR_SHIMEJIS,
  ShimejiCharacter,
  getShimejiSpriteUrl,
  MascotSelectorModal,
} from './MascotSelectorModal';
import { askStylistChat, ChatStylistPayload } from '../../api/aiApi';
import '../../styles/shimeji.css';

const SETTINGS_STORAGE_KEY = 'vfit.shimeji_settings';
const DEFAULT_CHARACTER = POPULAR_SHIMEJIS[0]; // Naruto Uzumaki 3D

export interface ShimejiSettings {
  enabled: boolean;
  autoSpeak: boolean;
  character: ShimejiCharacter;
}

const DEFAULT_SETTINGS: ShimejiSettings = {
  enabled: true,
  autoSpeak: true,
  character: DEFAULT_CHARACTER,
};

interface BubbleMessage {
  id: string;
  sender: 'user' | 'bot';
  text: string;
  time: string;
}

const QUICK_POSTURE_CHIPS = [
  '🧍 Khi Đứng thẳng thế nào?',
  '🪑 Khi Ngồi có tức bụng không?',
  '🏃 Khi Vận động có căng nách không?',
  '👕 Có nên đổi size khác không?',
];

function renderBubbleMarkdown(text: string): React.ReactNode {
  const lines = text.split('\n');
  return (
    <div className="vfit-bubble-md-body">
      {lines.map((line, lIdx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={lIdx} style={{ height: '0.3rem' }} />;
        if (trimmed.startsWith('### ') || trimmed.startsWith('## ') || trimmed.startsWith('# ')) {
          return (
            <div key={lIdx} className="vfit-bubble-md-h3">
              {trimmed.replace(/^#+\s*/, '')}
            </div>
          );
        }
        const isBullet = trimmed.startsWith('- ') || trimmed.startsWith('* ');
        const content = isBullet ? trimmed.slice(2) : trimmed;
        const parts = content.split(/(\*\*.*?\*\*)/g);
        const formatted = parts.map((part, pIdx) => {
          if (part.startsWith('**') && part.endsWith('**')) {
            return (
              <strong key={pIdx} className="vfit-bubble-md-bold">
                {part.slice(2, -2)}
              </strong>
            );
          }
          return part;
        });

        if (isBullet) {
          return (
            <div key={lIdx} className="vfit-bubble-md-bullet">
              <span className="vfit-bubble-bullet-dot">•</span>
              <div style={{ flex: 1 }}>{formatted}</div>
            </div>
          );
        }
        return <div key={lIdx}>{formatted}</div>;
      })}
    </div>
  );
}

export const ShimejiCompanion: React.FC = () => {
  const [settings, setSettings] = useState<ShimejiSettings>(() => {
    try {
      const saved = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        const matched = POPULAR_SHIMEJIS.find((c) => c.slug === parsed.character?.slug);
        const char = matched || DEFAULT_CHARACTER;
        return {
          enabled: parsed.enabled ?? true,
          autoSpeak: parsed.autoSpeak ?? true,
          character: char,
        };
      }
    } catch {}
    return DEFAULT_SETTINGS;
  });

  const [isModalOpen, setIsModalOpen] = useState(false);

  // Physics & Animation state
  const [pos, setPos] = useState<{ x: number; y: number }>(() => {
    const startX = Math.max(40, window.innerWidth - 180);
    const startY = Math.max(100, window.innerHeight - 110);
    return { x: startX, y: startY };
  });

  const [facingLeft, setFacingLeft] = useState(false);
  const [animState, setAnimState] = useState<'idle' | 'walk' | 'sit' | 'drag' | 'fall' | 'talk'>('idle');
  const [frameIndex, setFrameIndex] = useState(1);

  // ── Mascot Speech Bubble Assistant Chat State ──
  const character = settings.character || DEFAULT_CHARACTER;
  const shortName = (character.name || 'Bé Trợ Lý').split(' ')[0];

  const [isBubbleOpen, setIsBubbleOpen] = useState(false);
  const [messages, setMessages] = useState<BubbleMessage[]>([
    {
      id: 'welcome-0',
      sender: 'bot',
      text: `Chào bạn! Mình là **${character.name}**, bạn đồng hành may đo 3D của bạn! ✨\nKhi bạn thử đồ, hãy hỏi mình để biết khi **Đứng, Ngồi, Vận động** sẽ có cảm giác ra sao nhé!`,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);
  const [inputText, setInputText] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [lastFitContext, setLastFitContext] = useState<any>(null);

  // Đồng bộ lại lời thoại và lời chào khi người dùng đổi sang nhân vật khác (ví dụ từ Naruto sang Anya)
  const prevCharSlugRef = useRef(character.slug);
  useEffect(() => {
    if (prevCharSlugRef.current !== character.slug) {
      prevCharSlugRef.current = character.slug;
      setMessages((prev) => {
        const welcomeText = `Chào bạn! Mình là **${character.name}**, bạn đồng hành may đo 3D của bạn! ✨\nKhi bạn thử đồ, hãy hỏi mình để biết khi **Đứng, Ngồi, Vận động** sẽ có cảm giác ra sao nhé!`;
        // Nếu chỉ có 1 tin nhắn chào ban đầu thì thay thế hoàn toàn để tránh hardcode Naruto
        if (prev.length <= 1) {
          return [
            {
              id: `welcome-${character.slug}-${Date.now()}`,
              sender: 'bot',
              text: welcomeText,
              time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            },
          ];
        }
        // Nếu đã có hội thoại từ trước, thêm thông báo đã chuyển đổi sang bạn đồng hành mới
        return [
          ...prev,
          {
            id: `switch-${character.slug}-${Date.now()}`,
            sender: 'bot',
            text: `Mình là **${character.name}** đây! Mình đã sẵn sàng hỗ trợ bạn thử đồ rồi nè! ✨`,
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ];
      });
    }
  }, [character.name, character.slug]);

  // Refs for stable physics loop
  const posRef = useRef(pos);
  posRef.current = pos;
  const animStateRef = useRef(animState);
  animStateRef.current = animState;
  const facingLeftRef = useRef(facingLeft);
  facingLeftRef.current = facingLeft;
  const isBubbleOpenRef = useRef(isBubbleOpen);
  isBubbleOpenRef.current = isBubbleOpen;

  const isDraggingRef = useRef(false);
  const dragStartRef = useRef({ x: 0, y: 0, initPosX: 0, initPosY: 0, moved: false });
  const vyRef = useRef(0);
  const walkSpeedRef = useRef(0);

  const bubbleTimeoutRef = useRef<number | null>(null);
  const behaviorTimerRef = useRef<number | null>(null);
  const animFrameTimerRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (isBubbleOpen) {
      scrollToBottom();
    }
  }, [messages, isBubbleOpen, isThinking]);

  // Sync settings to localStorage and notify other components
  const updateSettings = useCallback((newSettings: Partial<ShimejiSettings>) => {
    setSettings((prev) => {
      const nextChar =
        newSettings.character && newSettings.character.slug
          ? newSettings.character
          : prev.character || DEFAULT_CHARACTER;
      const next = {
        ...prev,
        ...newSettings,
        character: nextChar,
      };
      try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      window.dispatchEvent(new CustomEvent('vfit:shimeji-settings-changed', { detail: next }));
      return next;
    });
  }, []);

  // Listen for open modal / settings events
  useEffect(() => {
    const handleOpenModal = () => setIsModalOpen(true);
    const handleSettingsChanged = (e: Event) => {
      const customEvent = e as CustomEvent<Partial<ShimejiSettings>>;
      if (customEvent.detail) {
        setSettings((prev) => {
          const detail = customEvent.detail;
          const mergedChar =
            detail.character && detail.character.slug
              ? detail.character
              : prev.character || DEFAULT_CHARACTER;
          return {
            enabled: detail.enabled ?? prev.enabled ?? true,
            autoSpeak: detail.autoSpeak ?? prev.autoSpeak ?? true,
            character: mergedChar,
          };
        });
      }
    };

    window.addEventListener('vfit:open-mascot-modal', handleOpenModal);
    window.addEventListener('vfit:shimeji-settings-changed', handleSettingsChanged);

    return () => {
      window.removeEventListener('vfit:open-mascot-modal', handleOpenModal);
      window.removeEventListener('vfit:shimeji-settings-changed', handleSettingsChanged);
    };
  }, []);

  // ── Gửi câu hỏi đến AI Assistant Backend và phản hồi ngay trong bóng thoại ──
  const handleSendQuery = async (queryText?: string, overrideContext?: any) => {
    const text = (queryText ?? inputText).trim();
    if (!text || isThinking) return;

    const userMsg: BubbleMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
    if (!queryText) setInputText('');
    setIsThinking(true);
    setIsBubbleOpen(true);

    // Mascot switches to talking animation
    setAnimState('talk');
    animStateRef.current = 'talk';
    setFrameIndex(5);

    try {
      const activeContext = overrideContext || lastFitContext || {};
      const payload: ChatStylistPayload = {
        query: text,
        character_name: character.name,
        height_cm: activeContext.heightCm,
        weight_kg: activeContext.weightKg,
        garment_category: activeContext.garmentCategory || 'tshirt',
        fit_preference: activeContext.fitPreference || 'regular',
        body_measurements: activeContext.bodyMeasurements,
        current_trial_specs: activeContext.currentTrialSpecs,
        fit_diagnostics: activeContext.fitDiagnostics,
      };

      const res = await askStylistChat(payload);

      const botMsg: BubbleMessage = {
        id: `bot-${Date.now()}`,
        sender: 'bot',
        text: res.reply || 'Mình chưa nhận được phản hồi từ phòng thử đồ, bạn thử hỏi lại xem sao nhé!',
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) => [...prev, botMsg]);
    } catch {
      const errorMsg: BubbleMessage = {
        id: `err-${Date.now()}`,
        sender: 'bot',
        text: '⚠️ Không thể kết nối với cố vấn AI lúc này. Bạn kiểm tra lại server nhé!',
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setIsThinking(false);
      setAnimState('sit');
      animStateRef.current = 'sit';
      setFrameIndex(11);
    }
  };

  // ── Lắng nghe sự kiện Phân Tích Cảm Giác Mặc (từ nút ở bảng thử đồ hoặc toàn cục) ──
  useEffect(() => {
    const handleFitAnalysisRequest = (e: Event) => {
      const customEv = e as CustomEvent<{
        query?: string;
        garmentCategory?: string;
        fitPreference?: string;
        heightCm?: number;
        weightKg?: number;
        bodyMeasurements?: Record<string, number>;
        currentTrialSpecs?: Record<string, any>;
        fitDiagnostics?: Record<string, any>;
      }>;
      if (!customEv.detail) return;

      const { query, ...context } = customEv.detail;
      setLastFitContext(context);
      setIsBubbleOpen(true);

      const promptText =
        query ||
        `Phân tích cảm giác mặc thực tế của ${context.currentTrialSpecs?.product_name || 'trang phục'} khi Đứng, Ngồi, Vận động. Liệt kê rõ chật ở đâu, rộng ở đâu và lời khuyên chọn size dễ hiểu nhất.`;

      void handleSendQuery(promptText, context);
    };

    const handleToggleChat = () => {
      setIsBubbleOpen((prev) => {
        const next = !prev;
        if (next) {
          setAnimState('sit');
          animStateRef.current = 'sit';
        }
        return next;
      });
    };

    const handleOpenChat = () => {
      setIsBubbleOpen(true);
      setAnimState('sit');
      animStateRef.current = 'sit';
    };

    const handleCloseChat = () => {
      setIsBubbleOpen(false);
      setAnimState('idle');
      animStateRef.current = 'idle';
    };

    window.addEventListener('vfit:open-stylist-with-fit', handleFitAnalysisRequest);
    window.addEventListener('vfit:toggle-stylist', handleToggleChat);
    window.addEventListener('vfit:open-stylist', handleOpenChat);
    window.addEventListener('vfit:close-stylist', handleCloseChat);

    return () => {
      window.removeEventListener('vfit:open-stylist-with-fit', handleFitAnalysisRequest);
      window.removeEventListener('vfit:toggle-stylist', handleToggleChat);
      window.removeEventListener('vfit:open-stylist', handleOpenChat);
      window.removeEventListener('vfit:close-stylist', handleCloseChat);
    };
  }, [lastFitContext]);

  // ── Tự động nhận xét sau khi thử đồ xong (Auto-Speech Commentary) ──
  useEffect(() => {
    const handleAutoComment = (e: Event) => {
      const customEvent = e as CustomEvent<{
        productName: string;
        size: string;
        category?: string;
        overallScore?: number;
        statusTitle?: string;
        tightZones?: string[];
        looseZones?: string[];
        goodZones?: string[];
        diagnosticsPayload?: any;
      }>;

      if (!customEvent.detail) return;
      const {
        productName,
        size,
        overallScore = 90,
        tightZones = [],
        looseZones = [],
        diagnosticsPayload,
      } = customEvent.detail;

      if (!settings.enabled || !settings.autoSpeak) return;

      if (diagnosticsPayload) {
        setLastFitContext(diagnosticsPayload);
      }

      let message = '';
      if (tightZones.length > 0) {
        const zonesStr = tightZones.slice(0, 2).join(' & ');
        message = `Áo/quần **${productName}** (Size ${size}) khi đứng nhìn rất tôn dáng, nhưng ngồi xuống sẽ hơi kích ở **${zonesStr}** đó nha! Cân nhắc tăng 1 size nếu bạn ngồi nhiều nè. 💡`;
      } else if (overallScore >= 88) {
        message = `Tuyệt vời! **${productName}** (Size ${size}) vừa vặn chuẩn chỉnh cả khi đứng lẫn lúc sải bước vận động. Tôn dáng lắm luôn á! ✨`;
      } else if (looseZones.length > 0) {
        const zonesStr = looseZones.slice(0, 2).join(' & ');
        message = `**${productName}** (Size ${size}) mặc rất thoáng mát thoải mái, phần **${zonesStr}** thụng nhẹ phóng khoáng! 🍃`;
      } else {
        message = `Mình vừa phân tích xong bộ **${productName}** (Size ${size}) cho bạn! Cần hỏi gì về độ vừa vặn cứ chat với mình nha! 💬`;
      }

      const commentMsg: BubbleMessage = {
        id: `auto-${Date.now()}`,
        sender: 'bot',
        text: message,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) => [...prev, commentMsg]);
      setIsBubbleOpen(true);

      setAnimState('talk');
      animStateRef.current = 'talk';
      setFrameIndex(5);

      if (bubbleTimeoutRef.current) window.clearTimeout(bubbleTimeoutRef.current);
      bubbleTimeoutRef.current = window.setTimeout(() => {
        setAnimState('sit');
        animStateRef.current = 'sit';
        setFrameIndex(11);
      }, 5000);
    };

    window.addEventListener('vfit:shimeji-auto-comment', handleAutoComment);
    return () => {
      window.removeEventListener('vfit:shimeji-auto-comment', handleAutoComment);
      if (bubbleTimeoutRef.current) window.clearTimeout(bubbleTimeoutRef.current);
    };
  }, [settings.enabled, settings.autoSpeak, character]);

  // ── Physics & Autonomous Walk / Sit Behavior Loop (Never Dies) ──
  useEffect(() => {
    if (!settings.enabled) return;

    let isRunning = true;
    let walkFrameAccum = 0;
    let lastTime = performance.now();

    const planNextBehavior = () => {
      if (!isRunning || isDraggingRef.current || animStateRef.current === 'drag' || animStateRef.current === 'fall') {
        return;
      }
      // Khi đang mở bóng thoại trò chuyện, ngồi yên một chỗ để người dùng đọc và tương tác
      if (isBubbleOpenRef.current) {
        walkSpeedRef.current = 0;
        setAnimState('sit');
        animStateRef.current = 'sit';
        behaviorTimerRef.current = window.setTimeout(planNextBehavior, 3000);
        return;
      }

      const randomChoice = Math.random();
      if (randomChoice < 0.5) {
        // Walk left or right
        const goLeft = Math.random() < 0.5;
        setFacingLeft(goLeft);
        facingLeftRef.current = goLeft;
        walkSpeedRef.current = goLeft ? -1.2 : 1.2;
        setAnimState('walk');
        animStateRef.current = 'walk';
        const walkDuration = 2600 + Math.random() * 3400;
        behaviorTimerRef.current = window.setTimeout(() => {
          walkSpeedRef.current = 0;
          planNextBehavior();
        }, walkDuration);
      } else if (randomChoice < 0.8) {
        // Sit down
        walkSpeedRef.current = 0;
        setAnimState('sit');
        animStateRef.current = 'sit';
        const sitDuration = 3500 + Math.random() * 4000;
        behaviorTimerRef.current = window.setTimeout(planNextBehavior, sitDuration);
      } else {
        // Idle
        walkSpeedRef.current = 0;
        setAnimState('idle');
        animStateRef.current = 'idle';
        const idleDuration = 2000 + Math.random() * 2500;
        behaviorTimerRef.current = window.setTimeout(planNextBehavior, idleDuration);
      }
    };

    // Schedule initial behavior
    behaviorTimerRef.current = window.setTimeout(planNextBehavior, 1200);

    const tick = (now: number) => {
      if (!isRunning) return;
      const dt = Math.min(50, now - lastTime);
      lastTime = now;

      const floorY = Math.max(100, window.innerHeight - 110);
      let { x, y } = posRef.current;

      // 1. Gravity (when falling)
      if (!isDraggingRef.current && y < floorY) {
        vyRef.current += 0.55;
        y += vyRef.current;
        if (y >= floorY) {
          y = floorY;
          if (vyRef.current > 4) {
            vyRef.current = -vyRef.current * 0.25;
          } else {
            vyRef.current = 0;
            setAnimState('sit');
            animStateRef.current = 'sit';
            if (behaviorTimerRef.current) window.clearTimeout(behaviorTimerRef.current);
            behaviorTimerRef.current = window.setTimeout(planNextBehavior, 1500);
          }
        }
        setPos({ x, y });
        posRef.current = { x, y };
      }

      // 2. Walking horizontal physics (chỉ đi khi không mở bóng thoại chat)
      if (!isDraggingRef.current && !isBubbleOpenRef.current && animStateRef.current === 'walk' && walkSpeedRef.current !== 0) {
        x += walkSpeedRef.current * (dt / 16);

        // Turn around on screen edge boundaries
        if (x <= 15) {
          x = 15;
          walkSpeedRef.current = Math.abs(walkSpeedRef.current);
          setFacingLeft(false);
          facingLeftRef.current = false;
        } else if (x >= window.innerWidth - 110) {
          x = window.innerWidth - 110;
          walkSpeedRef.current = -Math.abs(walkSpeedRef.current);
          setFacingLeft(true);
          facingLeftRef.current = true;
        }

        // Walk cycling frames (1 -> 2 -> 3)
        walkFrameAccum += dt;
        if (walkFrameAccum > 180) {
          walkFrameAccum = 0;
          setFrameIndex((prev) => (prev % 3) + 1);
        }

        setPos({ x, y });
        posRef.current = { x, y };
      }

      animFrameTimerRef.current = requestAnimationFrame(tick);
    };

    animFrameTimerRef.current = requestAnimationFrame(tick);

    return () => {
      isRunning = false;
      if (behaviorTimerRef.current) window.clearTimeout(behaviorTimerRef.current);
      if (animFrameTimerRef.current) cancelAnimationFrame(animFrameTimerRef.current);
    };
  }, [settings.enabled]);

  // ── Native Pointer Capture Drag & Click ──
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}

    isDraggingRef.current = true;
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      initPosX: posRef.current.x,
      initPosY: posRef.current.y,
      moved: false,
    };
    vyRef.current = 0;
    walkSpeedRef.current = 0;
    if (behaviorTimerRef.current) window.clearTimeout(behaviorTimerRef.current);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    const dist = Math.hypot(dx, dy);

    if (dist > 5) {
      dragStartRef.current.moved = true;
      if (animStateRef.current !== 'drag') {
        setAnimState('drag');
        animStateRef.current = 'drag';
      }
      const newX = Math.max(10, Math.min(window.innerWidth - 110, dragStartRef.current.initPosX + dx));
      const newY = Math.max(10, Math.min(window.innerHeight - 105, dragStartRef.current.initPosY + dy));
      setPos({ x: newX, y: newY });
      posRef.current = { x: newX, y: newY };
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}

    const wasMoved = dragStartRef.current.moved;

    if (!wasMoved) {
      // ── CLICK ACTION: Toggle Mascot Speech Bubble Assistant Chat ──
      setAnimState('sit');
      animStateRef.current = 'sit';
      setFrameIndex(11);
      setIsBubbleOpen((prev) => !prev);
      return;
    }

    // ── DROP ACTION: Check if released in air or on ground ──
    const floorY = Math.max(100, window.innerHeight - 110);
    if (posRef.current.y < floorY - 5) {
      setAnimState('fall');
      animStateRef.current = 'fall';
      vyRef.current = 1.0;
    } else {
      setAnimState('sit');
      animStateRef.current = 'sit';
    }
  };

  // Determine active frame
  const currentFrame =
    animState === 'drag'
      ? 15
      : animState === 'fall'
      ? 18
      : animState === 'sit'
      ? 11
      : animState === 'walk'
      ? frameIndex
      : animState === 'talk'
      ? 5
      : 1;

  const isFull3D = Boolean(character.hasFull3D || ['goku', 'gojo', 'pikachu', 'bakugo', 'gaara', 'ichigo'].includes(character.slug));
  const spriteUrl = isFull3D ? getShimejiSpriteUrl(character.slug || 'goku', currentFrame) : '';

  // Dynamic positioning for Speech Bubble: Clamp inside viewport
  const isAlignRight = pos.x > window.innerWidth - 300;
  const isAlignLeft = pos.x < 150;
  const isFlipDown = pos.y < 350;

  let bubblePlacementClass = '';
  if (isFlipDown) bubblePlacementClass += ' flip-down';
  if (isAlignRight) bubblePlacementClass += ' align-right';
  else if (isAlignLeft) bubblePlacementClass += ' align-left';

  if (!settings.enabled) return null;

  return (
    <>
      <div
        className={`vfit-shimeji-companion ${facingLeft ? 'vfit-shimeji-facing-left' : ''}`}
        style={{
          transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        title={`${character.name} • Trợ lý đồng hành 3D (Nhấp để trò chuyện, Kéo để di chuyển)`}
      >
        {/* ── Mascots Interactive Speech Bubble Assistant Chat ── */}
        {isBubbleOpen && (
          <div
            className={`vfit-shimeji-bubble ${bubblePlacementClass}`}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {/* Header: Mascot Name, Badge & Quick Switch */}
            <div className="vfit-shimeji-bubble-header">
              <div className="vfit-shimeji-bubble-title">
                <span className="vfit-bubble-avatar-dot">✨</span>
                <span className="vfit-bubble-name">{character.name}</span>
                <span className="vfit-bubble-badge">Bạn Đồng Hành</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <button
                  type="button"
                  className="vfit-bubble-btn-icon"
                  onClick={() => setIsModalOpen(true)}
                  title="Đổi sang nhân vật khác"
                >
                  🎭
                </button>
                <button
                  type="button"
                  className="vfit-shimeji-bubble-close"
                  onClick={() => setIsBubbleOpen(false)}
                  title="Đóng bóng thoại"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Scrollable Conversation Body */}
            <div className="vfit-bubble-messages">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`vfit-bubble-msg-row ${msg.sender === 'user' ? 'user' : 'bot'}`}
                >
                  <div className={`vfit-bubble-msg-bubble ${msg.sender === 'user' ? 'user' : 'bot'}`}>
                    {msg.sender === 'bot' ? renderBubbleMarkdown(msg.text) : msg.text}
                  </div>
                  <span className="vfit-bubble-msg-time">{msg.time}</span>
                </div>
              ))}
              {isThinking && (
                <div className="vfit-bubble-msg-row bot">
                  <div className="vfit-bubble-msg-bubble bot vfit-bubble-loading">
                    <span className="vfit-bubble-typing-text">{shortName} đang cảm nhận form dáng...</span>
                    <span className="vfit-chat-dot" />
                    <span className="vfit-chat-dot" />
                    <span className="vfit-chat-dot" />
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Quick Posture Chips */}
            <div className="vfit-bubble-chips">
              {QUICK_POSTURE_CHIPS.map((chip, idx) => (
                <button
                  key={idx}
                  type="button"
                  className="vfit-bubble-chip-btn"
                  onClick={() => void handleSendQuery(chip)}
                  disabled={isThinking}
                >
                  {chip}
                </button>
              ))}
            </div>

            {/* Interactive Input Bar */}
            <div className="vfit-bubble-input-bar">
              <input
                type="text"
                className="vfit-bubble-input"
                placeholder={`Hỏi ${shortName} về cảm giác mặc, độ vừa...`}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSendQuery();
                  }
                }}
                disabled={isThinking}
              />
              <button
                type="button"
                className="vfit-bubble-send-btn"
                onClick={() => void handleSendQuery()}
                disabled={isThinking || !inputText.trim()}
                title="Gửi câu hỏi"
              >
                ➤
              </button>
            </div>
          </div>
        )}

        {/* Shimeji 3D Animated Chibi Sprite / Companion Avatar */}
        <div className="vfit-shimeji-sprite-wrap">
          {isFull3D ? (
            <img
              src={spriteUrl}
              alt={character.name}
              className="vfit-shimeji-img"
              draggable={false}
            />
          ) : (
            <div
              className="vfit-shimeji-avatar-orb"
              style={{
                borderColor: character.themeColor || '#00f0ff',
                boxShadow: `0 0 18px ${character.themeColor || '#00f0ff'}88`,
              }}
              title={`${character.name} (${character.series})`}
            >
              <span style={{ fontSize: '2.2rem' }}>{character.icon || '✨'}</span>
            </div>
          )}
        </div>
      </div>

      {/* Mascot Selector Modal */}
      <MascotSelectorModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        selectedCharacter={character}
        onSelectCharacter={(char) => updateSettings({ character: char })}
        showShimeji={settings.enabled}
        onToggleShowShimeji={(val) => updateSettings({ enabled: val })}
        autoSpeak={settings.autoSpeak}
        onToggleAutoSpeak={(val) => updateSettings({ autoSpeak: val })}
      />
    </>
  );
};
