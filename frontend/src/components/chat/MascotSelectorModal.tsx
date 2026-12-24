import React, { useState, useMemo } from 'react';
import '../../styles/shimeji.css';

export interface ShimejiCharacter {
  id: string;
  name: string;
  slug: string;
  series: string;
  category: 'anime' | 'gaming' | 'cute' | 'genshin' | 'cyber';
  author?: string;
  hasFull3D?: boolean;
  icon?: string;
  themeColor?: string;
}

export const POPULAR_SHIMEJIS: ShimejiCharacter[] = [
  // 🌟 Kho Linh Vật Shimeji Đích Thực (Trích xuất từ các gói Shimeji chính thức)
  { id: 'goku', name: 'Son Goku', slug: 'goku', series: 'Dragon Ball Z', category: 'anime', hasFull3D: true, icon: '🥋', themeColor: '#f97316' },
  { id: 'gojo', name: 'Satoru Gojo', slug: 'gojo', series: 'Jujutsu Kaisen', category: 'anime', hasFull3D: true, icon: '👁️', themeColor: '#a855f7' },
  { id: 'pikachu', name: 'Pikachu Chibi', slug: 'pikachu', series: 'Pokémon', category: 'gaming', hasFull3D: true, icon: '⚡', themeColor: '#eab308' },
  { id: 'bakugo', name: 'Katsuki Bakugo', slug: 'bakugo', series: 'My Hero Academia', category: 'anime', hasFull3D: true, icon: '💥', themeColor: '#ef4444' },
  { id: 'gaara', name: 'Gaara', slug: 'gaara', series: 'Naruto Shippuden', category: 'anime', hasFull3D: true, icon: '⏳', themeColor: '#b45309' },
  { id: 'ichigo', name: 'Ichigo Kurosaki', slug: 'ichigo', series: 'Bleach', category: 'anime', hasFull3D: true, icon: '🗡️', themeColor: '#0ea5e9' },
];

export const getShimejiSpriteUrl = (slug: string, frame: number = 1): string => {
  const clean = slug.toLowerCase().trim();
  const pngCharacters = ['goku', 'gojo', 'pikachu', 'bakugo', 'gaara', 'ichigo'];
  if (pngCharacters.includes(clean)) {
    return `/images/mascots/${clean}/shime${frame}.png`;
  }
  return `/images/mascots/goku/shime${frame}.png`;
};

interface MascotSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedCharacter: ShimejiCharacter;
  onSelectCharacter: (char: ShimejiCharacter) => void;
  showShimeji: boolean;
  onToggleShowShimeji: (val: boolean) => void;
  autoSpeak: boolean;
  onToggleAutoSpeak: (val: boolean) => void;
}

export const MascotSelectorModal: React.FC<MascotSelectorModalProps> = ({
  isOpen,
  onClose,
  selectedCharacter,
  onSelectCharacter,
  showShimeji,
  onToggleShowShimeji,
  autoSpeak,
  onToggleAutoSpeak,
}) => {
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<'all' | 'anime' | 'gaming'>('all');
  const [customList, setCustomList] = useState<ShimejiCharacter[]>([]);

  const allCharacters = useMemo(() => {
    return [...POPULAR_SHIMEJIS, ...customList];
  }, [customList]);

  const filteredCharacters = useMemo(() => {
    return allCharacters.filter((c) => {
      if (activeTab !== 'all' && c.category !== activeTab) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        c.name.toLowerCase().includes(q) ||
        c.slug.toLowerCase().includes(q) ||
        c.series.toLowerCase().includes(q)
      );
    });
  }, [allCharacters, activeTab, search]);

  const handleAddCustomSlug = () => {
    const slugClean = search.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
    if (!slugClean) return;
    const exists = allCharacters.some((c) => c.slug === slugClean);
    if (exists) {
      const found = allCharacters.find((c) => c.slug === slugClean);
      if (found) onSelectCharacter(found);
      return;
    }
    const newChar: ShimejiCharacter = {
      id: `custom-${slugClean}`,
      name: slugClean.charAt(0).toUpperCase() + slugClean.slice(1).replace(/-/g, ' '),
      slug: slugClean,
      series: 'Shimeji Companion',
      category: 'anime',
      hasFull3D: true,
      icon: '✨',
      themeColor: '#00f0ff',
    };
    setCustomList((prev) => [newChar, ...prev]);
    onSelectCharacter(newChar);
  };

  if (!isOpen) return null;

  return (
    <div className="vfit-mascot-modal-overlay" onClick={onClose}>
      <div className="vfit-mascot-modal-card" onClick={(e) => e.stopPropagation()}>
        {/* Modal Header */}
        <div className="vfit-mascot-modal-header">
          <div className="vfit-mascot-modal-title">
            <span>🎭</span>
            <span>Kho Nhân Vật Bạn Đồng Hành Shimeji Anime</span>
          </div>
          <button
            type="button"
            className="vfit-shimeji-bubble-close"
            onClick={onClose}
            title="Đóng modal"
          >
            ✕
          </button>
        </div>

        {/* Search Bar & Custom Slug Input */}
        <div className="vfit-mascot-search-bar">
          <input
            type="text"
            className="vfit-mascot-search-input"
            placeholder="🔍 Tìm kiếm nhân vật (Goku, Gojo, Pikachu, Bakugo, Gaara, Ichigo)..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleAddCustomSlug();
            }}
          />
          {search.trim() && (
            <button
              type="button"
              className="vfit-mascot-btn-custom-add"
              onClick={handleAddCustomSlug}
              title="Chọn nhân vật này"
            >
              Chọn "{search.trim()}"
            </button>
          )}
        </div>

        {/* Filter Categories */}
        <div style={{ display: 'flex', gap: '0.4rem', padding: '0.5rem 1.25rem', background: 'rgba(10, 16, 30, 0.7)', borderBottom: '1px solid rgba(255,255,255,0.06)', overflowX: 'auto' }}>
          {[
            { id: 'all', label: 'Tất cả' },
            { id: 'anime', label: 'Anime & Manga' },
            { id: 'gaming', label: 'Gaming & Chibi' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as any)}
              style={{
                background: activeTab === tab.id ? 'rgba(0, 240, 255, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                color: activeTab === tab.id ? '#00f0ff' : '#94a3b8',
                border: activeTab === tab.id ? '1px solid #00f0ff' : '1px solid transparent',
                borderRadius: '6px',
                padding: '0.3rem 0.65rem',
                fontSize: '0.74rem',
                fontWeight: 700,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                transition: 'all 0.15s ease',
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Character Grid */}
        <div className="vfit-mascot-grid">
          {filteredCharacters.length === 0 ? (
            <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '2rem 1rem', color: '#94a3b8', fontSize: '0.85rem' }}>
              <p>Không tìm thấy nhân vật nào phù hợp với từ khóa "{search}".</p>
            </div>
          ) : (
            filteredCharacters.map((char) => {
              const currentSlug = selectedCharacter?.slug || 'goku';
              const isSelected = currentSlug === char.slug;
              const hasFull3D = Boolean(char.hasFull3D || ['goku', 'gojo', 'pikachu', 'bakugo', 'gaara', 'ichigo'].includes(char.slug));
              return (
                <div
                  key={char.id}
                  className={`vfit-mascot-card ${isSelected ? 'selected' : ''}`}
                  onClick={() => onSelectCharacter(char)}
                  title={`${char.name} (${char.series})`}
                >
                  {isSelected && <span className="vfit-mascot-selected-check">✓</span>}
                  {hasFull3D && <span className="vfit-mascot-3d-badge">✨ Shimeji Anime</span>}
                  <div className="vfit-mascot-card-img-wrap">
                    {hasFull3D ? (
                      <img
                        src={getShimejiSpriteUrl(char.slug, 1)}
                        alt={char.name}
                        className="vfit-mascot-card-img"
                        loading="lazy"
                      />
                    ) : (
                      <div
                        className="vfit-mascot-card-placeholder"
                        style={{
                          background: char.themeColor
                            ? `radial-gradient(circle, ${char.themeColor}33 0%, rgba(15,23,42,0.85) 70%)`
                            : 'rgba(30, 41, 59, 0.85)',
                          borderColor: char.themeColor || 'rgba(0, 240, 255, 0.35)',
                        }}
                      >
                        <span className="vfit-mascot-placeholder-icon">{char.icon || '✨'}</span>
                      </div>
                    )}
                  </div>
                  <div className="vfit-mascot-card-name">{char.name}</div>
                  <div className="vfit-mascot-card-source">{char.series}</div>
                </div>
              );
            })
          )}
        </div>

        {/* Modal Footer with Settings Toggles */}
        <div className="vfit-mascot-modal-footer">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <label className="vfit-mascot-toggle-group" title="Bật hoặc tạm ẩn linh vật trên màn hình">
              <input
                type="checkbox"
                className="vfit-mascot-toggle-checkbox"
                checked={showShimeji}
                onChange={(e) => onToggleShowShimeji(e.target.checked)}
              />
              <span>Bật linh vật Shimeji trên màn hình</span>
            </label>

            <label className="vfit-mascot-toggle-group" title="Khi thử đồ xong, linh vật tự động hiện bóng thoại nhận xét cảm giác mặc">
              <input
                type="checkbox"
                className="vfit-mascot-toggle-checkbox"
                checked={autoSpeak}
                onChange={(e) => onToggleAutoSpeak(e.target.checked)}
              />
              <span>Tự động nhận xét cảm giác mặc khi thử đồ xong 🔊</span>
            </label>
          </div>

          <button
            type="button"
            className="vfit-mascot-btn-custom-add"
            onClick={onClose}
            style={{ padding: '0.55rem 1.25rem', fontSize: '0.84rem' }}
          >
            Hoàn tất
          </button>
        </div>
      </div>
    </div>
  );
};
