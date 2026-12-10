'use client';

import React, { useState, useEffect, useRef } from 'react';
import { 
  Radio, 
  MessageSquare, 
  Volume2, 
  VolumeX, 
  QrCode, 
  Share2, 
  User, 
  Wifi, 
  Lock, 
  Check,
  Palette,
  Plus,
  MoreVertical,
  X,
  Sparkles,
  ExternalLink,
  Clock,
  HelpCircle,
  Type,
  LayoutGrid,
  Trash2,
  LogOut,
  PanelLeft
} from 'lucide-react';
import { getAvatarColor, formatRemainingTime } from '@/lib/peer';
import { sounds } from '@/lib/sound';

const THEME_COLORS = {
  sapphire: '#3b82f6',
  silk: '#7c3aed',
  cyberpunk: '#f43f5e',
  amber: '#f59e0b',
  amethyst: '#a855f7',
  emerald: '#00f59b',
  obsidian: '#e4e4e7',
  frost: '#38bdf8'
};

export default function Navbar({
  activeTab,
  setActiveTab,
  roomName,
  peerCount,
  totalParticipants = 1,
  userProfile,
  onOpenProfile,
  onOpenQr,
  soundMuted,
  onToggleSound,
  currentTheme = 'sapphire',
  onOpenAppearance,
  isRoomProtected = false,
  onOpenRoomModal,
  autoDeleteExpiresAt = null,
  onOpenAbout,
  isStealthTextMode = false,
  onToggleStealthText,
  onOpenRoomDetails,
  onClearChat,
  onLeaveRoom
}) {
  const [copied, setCopied] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [, setTimeTick] = useState(0);
  const [brandSuffix, setBrandSuffix] = useState('chat');
  const mobileMenuRef = useRef(null);
  const avatarStyle = getAvatarColor(userProfile?.colorIndex || 0);

  // Dynamic brand suffix based on domain (intekdrop vs intekchat)
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const host = window.location.hostname.toLowerCase();
      if (host.includes('intekdrop') || host.includes('drop')) {
        setBrandSuffix('drop');
      } else {
        setBrandSuffix('chat');
      }
    }
  }, []);

  // Smooth live countdown update
  useEffect(() => {
    if (!autoDeleteExpiresAt) return;
    const interval = setInterval(() => setTimeTick((t) => t + 1), 1000);
    return () => clearInterval(interval);
  }, [autoDeleteExpiresAt]);

  // Close mobile menu when clicking outside or pressing Escape
  useEffect(() => {
    if (!showMobileMenu) return;

    const handleClickOutside = (e) => {
      if (mobileMenuRef.current && !mobileMenuRef.current.contains(e.target)) {
        setShowMobileMenu(false);
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setShowMobileMenu(false);
      }
    };

    window.addEventListener('pointerdown', handleClickOutside, true);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', handleClickOutside, true);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [showMobileMenu]);

  const handleCopyLink = () => {
    if (typeof window === 'undefined') return;
    const url = window.location.href;
    navigator.clipboard.writeText(url).then(() => {
      sounds.playSuccess();
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <header className="navbar-wrapper">
      <div className="navbar">
        <div className="nav-left">
          <div className="logo-container">
            <h1 className="sr-only">
              {brandSuffix === 'drop'
                ? 'intekdrop - Ultra-Fast P2P File Sharing & Local AirDrop Alternative'
                : 'intekchat - Private Encrypted Room Chat & Ultra-Fast P2P File Sharing'}
            </h1>
            <div className="logo-glow-ring">
              <svg viewBox="0 0 64 64" fill="none" className="logo-svg" width="24" height="24">
                <defs>
                  <linearGradient id="nav-grad-cyan-pink" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#00f2fe" />
                    <stop offset="50%" stopColor="#7928ca" />
                    <stop offset="100%" stopColor="#ff0080" />
                  </linearGradient>
                  <filter id="nav-neon-glow" x="-20%" y="-20%" width="140%" height="140%">
                    <feGaussianBlur stdDeviation="1.5" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                </defs>
                <g filter="url(#nav-neon-glow)" transform="translate(6, 6) scale(0.8125)">
                  <path d="M 20 32 C 8 32, 8 16, 20 16 C 32 16, 32 48, 44 48 C 56 48, 56 32, 44 32 C 32 32, 32 16, 20 16" 
                        stroke="url(#nav-grad-cyan-pink)" 
                        strokeWidth="5.5" 
                        strokeLinecap="round" 
                        strokeLinejoin="round" 
                        fill="none" />
                  <path d="M 12 32 Q 22 18, 32 32 T 52 32" 
                        stroke="#00f2fe" 
                        strokeWidth="2.5" 
                        strokeLinecap="round" 
                        fill="none" 
                        opacity="0.95" />
                  <circle cx="20" cy="8" r="3.5" fill="#00f2fe" />
                  <circle cx="32" cy="32" r="2.5" fill="#ff0080" />
                </g>
              </svg>
            </div>
            <div className="logo-text-group">
              <span className="logo-title">intek<span className="logo-accent">{brandSuffix}</span></span>
            </div>
          </div>

          {/* Section Tabs - Desktop Flagship Switcher */}
          <div className="nav-tabs desktop-nav-tabs">
            <button
              id="tab-drop"
              type="button"
              className={`nav-tab nav-tab-drop ${activeTab === 'drop' ? 'active' : ''}`}
              onClick={() => setActiveTab('drop')}
              title="IntekDrop: Ultra High-Speed Local & Room File Sharing"
            >
              <div className="tab-icon-wrap icon-drop">
                <Radio size={16} />
                {activeTab === 'drop' && <span className="tab-pulse-ring-cyan" />}
              </div>
              <span className="tab-title">IntekDrop</span>
              <span className="tab-pill pill-drop">Files</span>
            </button>

            <button
              id="tab-chat"
              type="button"
              className={`nav-tab nav-tab-chat ${activeTab === 'chat' ? 'active' : ''}`}
              onClick={() => setActiveTab('chat')}
              title="IntekChat: Private Encrypted Room Chat & Media"
            >
              <div className="tab-icon-wrap icon-chat">
                <MessageSquare size={16} />
                {activeTab === 'chat' && <span className="tab-pulse-ring-purple" />}
              </div>
              <span className="tab-title">IntekChat</span>
              <span className="tab-pill pill-chat">Chat</span>
            </button>
          </div>

          {/* IntekEdit Suite Ecosystem Button in Header */}
          <a
            href="https://intekedit.vercel.app"
            target="_blank"
            rel="noopener noreferrer"
            className="nav-intekedit-badge"
            title="Open IntekEdit: 100% Private Document & Photo Suite (Zero Uploads)"
          >
            <span className="intekedit-pulse-dot" />
            <Sparkles size={13} className="intekedit-sparkle-icon" />
            <span className="intekedit-name">IntekEdit Suite</span>
            <ExternalLink size={11} className="intekedit-arrow" />
          </a>
        </div>

        <div className="nav-right">
          {/* Network / Room Status Badge: Shown in IntekChat or when joined in a Room */}
          {(activeTab === 'chat' || roomName) && (
            <button 
              type="button"
              className="network-pill interactive-pill" 
              onClick={onOpenRoomModal}
              title={roomName ? `In room: #${roomName}. Click to manage.` : 'On Local Wi-Fi Network. Click to create or join a room.'}
            >
              {roomName ? (
                <>
                  <Lock size={14} className={isRoomProtected ? 'text-pink' : 'text-accent'} />
                  <span className="room-label">#{roomName}</span>
                  {isRoomProtected && <span className="room-mini-badge">🔒</span>}
                  {autoDeleteExpiresAt && (
                    <span 
                      className="room-autodelete-badge" 
                      title={`Room self-destructs in ${formatRemainingTime(autoDeleteExpiresAt)}`}
                    >
                      <Clock size={11} className="autodelete-clock text-amber" />
                      <span className="autodelete-timer-text">{formatRemainingTime(autoDeleteExpiresAt)}</span>
                    </span>
                  )}
                </>
              ) : (
                <>
                  <Wifi size={14} className="text-cyan" />
                  <span className="room-label">Local Wi-Fi</span>
                </>
              )}
              <span className="peer-badge" title="Active participants in real time">
                <span className="realtime-live-dot" />
                <span className="desktop-peer-text">
                  {roomName 
                    ? (totalParticipants <= 1 ? '1 in room (You)' : `${totalParticipants} in room`) 
                    : `${peerCount} ${peerCount === 1 ? 'device' : 'devices'}`}
                </span>
                <span className="mobile-peer-badge-count">
                  {roomName ? totalParticipants : peerCount}
                </span>
              </span>
            </button>
          )}

          {/* DESKTOP ACTIONS: All visible horizontally on desktop */}
          <div className="desktop-actions-group">
            {activeTab === 'chat' && (
              <button
                type="button"
                className="icon-btn btn-room-trigger"
                onClick={onOpenRoomModal}
                title="Create New Room or Join with Password"
                aria-label="Room Manager"
              >
                <Plus size={18} />
              </button>
            )}

            <button 
              type="button"
              className="icon-btn" 
              onClick={onOpenQr} 
              title={activeTab === 'drop' ? "IntekDrop Device Pairing QR" : "IntekChat Room QR & Link"}
              aria-label="QR Code"
            >
              <QrCode size={18} />
            </button>

            <button 
              type="button"
              className="icon-btn" 
              onClick={handleCopyLink} 
              title="Copy Invitation Link"
              aria-label="Copy Link"
            >
              {copied ? <Check size={18} className="text-emerald" /> : <Share2 size={18} />}
            </button>

            {/* Combined Theme & Wallpaper Button */}
            <button 
              type="button"
              className="icon-btn" 
              onClick={() => onOpenAppearance?.('theme')} 
              title="Customize Theme & Wallpaper"
              aria-label="Theme & Wallpaper"
            >
              <Palette size={18} />
            </button>

            {/* Sound Toggle */}
            <button 
              type="button"
              className="icon-btn" 
              onClick={onToggleSound} 
              title={soundMuted ? 'Unmute Audio Chimes' : 'Mute Audio Chimes'}
              aria-label="Toggle Sound"
            >
              {soundMuted ? <VolumeX size={18} className="text-muted" /> : <Volume2 size={18} className="text-cyan" />}
            </button>

            {/* About & FAQ */}
            <button 
              type="button"
              className="icon-btn" 
              onClick={onOpenAbout} 
              title="About & FAQ: How IntekDrop & IntekChat Work"
              aria-label="About and FAQ"
            >
              <HelpCircle size={18} />
            </button>

            {/* User Profile Chip */}
            <button 
              type="button"
              className="profile-chip" 
              onClick={onOpenProfile}
              title="Click to change your alias or avatar"
            >
              <div 
                className="profile-avatar" 
                style={{ 
                  background: avatarStyle.bg, 
                  borderColor: avatarStyle.border, 
                  color: avatarStyle.text,
                  boxShadow: `0 0 10px ${avatarStyle.glow}` 
                }}
              >
                <User size={14} />
              </div>
              <span className="profile-name">{userProfile?.name || 'Anonymous'}</span>
            </button>
          </div>

          {/* MOBILE TOGGLE BUTTON: Single sleek trigger for all mobile options */}
          <div className="mobile-toggle-wrap" ref={mobileMenuRef}>
            <a
              href="https://intekedit.vercel.app"
              target="_blank"
              rel="noopener noreferrer"
              className="mobile-header-intekedit-badge"
              title="Open IntekEdit: 100% Private Document & Photo Suite (Zero Uploads)"
            >
              <span className="intekedit-pulse-dot" />
              <Sparkles size={12} className="intekedit-sparkle-icon" />
              <span className="intekedit-name">IntekEdit</span>
              <ExternalLink size={10} className="intekedit-arrow" />
            </a>

            <button
              type="button"
              className={`mobile-menu-toggle-btn ${showMobileMenu ? 'active' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                sounds.playClick();
                setShowMobileMenu((prev) => !prev);
              }}
              title="Toggle Menu & Options"
              aria-label="Toggle Menu"
              aria-expanded={showMobileMenu}
            >
              {showMobileMenu ? <X size={19} /> : <MoreVertical size={19} />}
            </button>

            {/* MOBILE QUICK MENU DROPDOWN (100% Options Parity With Desktop) */}
            {showMobileMenu && (
              <>
                <div 
                  className="mobile-menu-backdrop" 
                  onClick={() => setShowMobileMenu(false)}
                />
                <div className="mobile-menu-dropdown animate-fade-in">
                  {/* Dedicated Header with Title & Explicit Close Button */}
                  <div className="mobile-menu-header">
                    <span className="mobile-menu-title">Quick Menu</span>
                    <button 
                      type="button" 
                      className="mobile-menu-close-btn"
                      onClick={() => {
                        sounds.playClick();
                        setShowMobileMenu(false);
                      }}
                      title="Close Menu"
                      aria-label="Close Menu"
                    >
                      <X size={15} />
                    </button>
                  </div>

                  {/* Mode Switcher Tabs inside mobile drawer */}
                  <div className="mobile-menu-tabs-header">
                    <button
                      type="button"
                      className={`mobile-menu-tab-btn ${activeTab === 'drop' ? 'active' : ''}`}
                      onClick={() => {
                        sounds.playClick();
                        setActiveTab('drop');
                        setShowMobileMenu(false);
                      }}
                    >
                      <Radio size={14} />
                      <span>IntekDrop</span>
                    </button>
                    <button
                      type="button"
                      className={`mobile-menu-tab-btn ${activeTab === 'chat' ? 'active' : ''}`}
                      onClick={() => {
                        sounds.playClick();
                        setActiveTab('chat');
                        setShowMobileMenu(false);
                      }}
                    >
                      <MessageSquare size={14} />
                      <span>IntekChat</span>
                    </button>
                  </div>

                  <div className="mobile-menu-divider" />

                  {/* IntekEdit Companion Card in Mobile Menu */}
                  <a
                    href="https://intekedit.vercel.app"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mobile-intekedit-card"
                    onClick={() => {
                      sounds.playClick();
                      setShowMobileMenu(false);
                    }}
                    title="Open IntekEdit: 100% Private Document & Photo Suite"
                  >
                    <div className="mobile-intekedit-left">
                      <span className="intekedit-pulse-dot" />
                      <Sparkles size={16} className="text-emerald" />
                      <div className="mobile-intekedit-text-group">
                        <span className="mobile-intekedit-title">
                          IntekEdit <span className="mobile-intekedit-tag">Suite</span>
                        </span>
                        <span className="mobile-intekedit-sub">100% On-Device Photo & PDF Editor</span>
                      </div>
                    </div>
                    <ExternalLink size={13} className="mobile-intekedit-ext text-emerald" />
                  </a>

                  <div className="mobile-menu-items">
                    {/* Room Manager */}
                    <button
                      type="button"
                      className="mobile-menu-item"
                      onClick={() => {
                        sounds.playClick();
                        setShowMobileMenu(false);
                        onOpenRoomModal?.();
                      }}
                    >
                      <div className="mobile-item-left">
                        <Plus size={15} className="text-cyan" />
                        <span>Room Manager</span>
                      </div>
                      {roomName && <span className="mobile-item-badge font-mono">#{roomName}</span>}
                    </button>

                    {/* Chat-specific quick options inside existing Quick Menu */}
                    {activeTab === 'chat' && (
                      <>
                        {roomName && (
                          <button
                            type="button"
                            className="mobile-menu-item"
                            onClick={() => {
                              sounds.playClick();
                              setShowMobileMenu(false);
                              onOpenRoomDetails?.();
                            }}
                          >
                            <div className="mobile-item-left">
                              <PanelLeft size={15} className="text-cyan" />
                              <span>Room Details</span>
                            </div>
                          </button>
                        )}

                        <button
                          type="button"
                          className="mobile-menu-item"
                          onClick={() => {
                            sounds.playClick();
                            onToggleStealthText?.();
                            setShowMobileMenu(false);
                          }}
                        >
                          <div className="mobile-item-left">
                            {isStealthTextMode ? <LayoutGrid size={15} className="text-accent" /> : <Type size={15} className="text-cyan" />}
                            <span>{isStealthTextMode ? 'Rich Media Mode' : 'Switch to Text'}</span>
                          </div>
                          {isStealthTextMode && <span className="mobile-item-badge text-accent">On</span>}
                        </button>

                        <button
                          type="button"
                          className="mobile-menu-item"
                          onClick={() => {
                            sounds.playClick();
                            setShowMobileMenu(false);
                            if (window.confirm('Clear all chat messages from this session?')) {
                              onClearChat?.();
                            }
                          }}
                        >
                          <div className="mobile-item-left">
                            <Trash2 size={15} className="text-amber" />
                            <span>Clear Chat</span>
                          </div>
                        </button>

                        {roomName && (
                          <button
                            type="button"
                            className="mobile-menu-item"
                            onClick={() => {
                              sounds.playClick();
                              setShowMobileMenu(false);
                              if (window.confirm(`Leave room #${roomName} and return to Local Wi-Fi?`)) {
                                onLeaveRoom?.();
                              }
                            }}
                          >
                            <div className="mobile-item-left">
                              <LogOut size={15} className="text-pink" />
                              <span className="text-pink">Leave Room</span>
                            </div>
                          </button>
                        )}
                      </>
                    )}

                    {/* QR Code & Scanner */}
                    <button
                      type="button"
                      className="mobile-menu-item"
                      onClick={() => {
                        sounds.playClick();
                        setShowMobileMenu(false);
                        onOpenQr?.();
                      }}
                    >
                      <div className="mobile-item-left">
                        <QrCode size={16} className="text-cyan" />
                        <span>QR Scanner</span>
                      </div>
                    </button>

                    {/* Share Link */}
                    <button
                      type="button"
                      className="mobile-menu-item"
                      onClick={() => {
                        handleCopyLink();
                      }}
                    >
                      <div className="mobile-item-left">
                        {copied ? <Check size={16} className="text-emerald" /> : <Share2 size={16} className="text-pink" />}
                        <span>{copied ? 'Link Copied!' : 'Copy Room Link'}</span>
                      </div>
                      {copied && <span className="mobile-item-badge text-emerald">Copied</span>}
                    </button>

                    {/* Combined Theme & Wallpaper */}
                    <button
                      type="button"
                      className="mobile-menu-item"
                      onClick={() => {
                        sounds.playClick();
                        setShowMobileMenu(false);
                        onOpenAppearance?.('theme');
                      }}
                    >
                      <div className="mobile-item-left">
                        <Palette size={16} className="text-accent" />
                        <span>Theme & Wallpaper</span>
                      </div>
                      <span 
                        className="mobile-theme-indicator" 
                        style={{ backgroundColor: THEME_COLORS[currentTheme] || '#3b82f6' }} 
                      />
                    </button>

                    {/* Sound Toggle */}
                    <button
                      type="button"
                      className="mobile-menu-item"
                      onClick={() => {
                        sounds.playClick();
                        onToggleSound?.();
                      }}
                    >
                      <div className="mobile-item-left">
                        {soundMuted ? <VolumeX size={16} className="text-muted" /> : <Volume2 size={16} className="text-cyan" />}
                        <span>Sound Effects</span>
                      </div>
                      <span className={`mobile-item-badge ${soundMuted ? 'text-muted' : 'text-cyan'}`}>
                        {soundMuted ? 'Off' : 'On'}
                      </span>
                    </button>

                    {/* About & FAQ */}
                    <button
                      type="button"
                      className="mobile-menu-item"
                      onClick={() => {
                        sounds.playClick();
                        setShowMobileMenu(false);
                        onOpenAbout?.();
                      }}
                      aria-label="About and FAQ"
                    >
                      <div className="mobile-item-left">
                        <HelpCircle size={16} className="text-cyan" />
                        <span>About &amp; FAQ</span>
                      </div>
                      <span className="mobile-item-badge text-cyan">Docs</span>
                    </button>

                    {/* My Profile */}
                    <button
                      type="button"
                      className="mobile-menu-item"
                      onClick={() => {
                        sounds.playClick();
                        setShowMobileMenu(false);
                        onOpenProfile?.();
                      }}
                    >
                      <div className="mobile-item-left">
                        <User size={16} className="text-cyan" />
                        <span>Profile</span>
                      </div>
                      <span className="mobile-item-badge profile-badge">{userProfile?.name || 'Anonymous'}</span>
                    </button>
                  </div>

                  {/* Sleek Linen Creator Credit inside Mobile Quick Menu */}
                  <div className="mobile-menu-credit-footer">
                    <span className="credit-line credit-line-left" aria-hidden="true" />
                    <span className="credit-text">
                      Designed &amp; Developed by{' '}
                      <a
                        href="https://intekhab-ansari.vercel.app/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="credit-author-link"
                        onClick={() => setShowMobileMenu(false)}
                      >
                        Intekhab Ansari
                      </a>
                    </span>
                    <span className="credit-line credit-line-right" aria-hidden="true" />
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
