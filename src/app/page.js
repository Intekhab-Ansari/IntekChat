'use client';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { io } from 'socket.io-client';
import Navbar from '@/components/Navbar';
import RadarView from '@/components/IntekDrop/RadarView';
import ChatView from '@/components/IntekChat/ChatView';
import ProfileModal from '@/components/Modals/ProfileModal';
import QrModal from '@/components/Modals/QrModal';
import FileReceiveModal from '@/components/Modals/FileReceiveModal';
import IncomingTransferModal from '@/components/Modals/IncomingTransferModal';
import RoomModal from '@/components/Modals/RoomModal';
import PasswordPromptModal from '@/components/Modals/PasswordPromptModal';
import WallpaperModal from '@/components/Modals/WallpaperModal';
import AboutFaqModal from '@/components/Modals/AboutFaqModal';
import { getOrCreatePeerProfile } from '@/lib/peer';
import { sounds } from '@/lib/sound';
import { deriveKey, encryptPayload, decryptPayload, hashPassword } from '@/lib/crypto';
import { WebRTCManager } from '@/lib/webrtc';
import { CloudSignalingAdapter } from '@/lib/cloudSignaling';
import { compressWallpaperImage } from '@/lib/wallpapers';

const getRoomStorageKey = (rName) => {
  const clean = (rName || 'lobby').trim().toLowerCase().replace(/\s+/g, '-');
  return `intekchat_room_msgs_${clean}`;
};

export default function Home() {
  const [activeTab, setActiveTab] = useState(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab');
      if (tabParam === 'chat' || tabParam === 'drop') return tabParam;
      if (params.get('pair')) return 'drop';
      if (params.get('room')) return 'chat';
      if (window.location.hash === '#chat') return 'chat';
      if (window.location.hash === '#drop') return 'drop';
      const host = window.location.hostname.toLowerCase();
      if (host.includes('intekchat') || host.includes('chat')) return 'chat';
      if (host.includes('intekdrop') || host.includes('drop')) return 'drop';
    }
    return 'drop';
  });
  const [roomName, setRoomName] = useState('');
  const [roomPassword, setRoomPassword] = useState('');
  const [isRoomProtected, setIsRoomProtected] = useState(false);
  const [autoDeleteExpiresAt, setAutoDeleteExpiresAt] = useState(null);
  const autoDeleteExpiresAtRef = useRef(null);
  useEffect(() => {
    autoDeleteExpiresAtRef.current = autoDeleteExpiresAt;
  }, [autoDeleteExpiresAt]);
  const [totalParticipants, setTotalParticipants] = useState(1);
  const [dropPairId, setDropPairId] = useState('');
  const [isRoomModalOpen, setIsRoomModalOpen] = useState(false);
  const [roomModalInitialTab, setRoomModalInitialTab] = useState('create');
  const [isPasswordPromptOpen, setIsPasswordPromptOpen] = useState(false);
  const [passwordPromptError, setPasswordPromptError] = useState('');
  const [pendingRoom, setPendingRoom] = useState('');

  const [peers, setPeers] = useState([]);
  const [userProfile, setUserProfile] = useState(null);
  const [messages, setMessages] = useState([]);
  const [typingUsers, setTypingUsers] = useState([]);
  const [syncedWallpaper, setSyncedWallpaper] = useState(null);
  const [activeTransfers, setActiveTransfers] = useState({});
  const [incomingTransferRequests, setIncomingTransferRequests] = useState([]);
  const [receivedFileModal, setReceivedFileModal] = useState(null);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [qrModalMode, setQrModalMode] = useState('show');
  const [soundMuted, setSoundMuted] = useState(false);
  const [currentTheme, setCurrentTheme] = useState('sapphire'); // 'sapphire' | 'silk' | 'cyberpunk' | 'amber' | 'amethyst' | 'emerald' | 'obsidian' | 'frost'
  const [isAppearanceModalOpen, setIsAppearanceModalOpen] = useState(false);
  const [isAboutModalOpen, setIsAboutModalOpen] = useState(false);
  const [appearanceInitialTab, setAppearanceInitialTab] = useState('theme');
  const [wallpaperType, setWallpaperType] = useState('doodles');
  const [customWallpaper, setCustomWallpaper] = useState(null);
  const [wallpaperOpacity, setWallpaperOpacity] = useState(18);
  const [wallpaperBlur, setWallpaperBlur] = useState(false);
  const [isStealthTextMode, setIsStealthTextMode] = useState(false);
  const [isRoomSidebarOpen, setIsRoomSidebarOpen] = useState(false);

  const socketRef = useRef(null);
  const webrtcRef = useRef(null);
  const cryptoKeyRef = useRef(null);
  const cancelTokensRef = useRef(new Set());
  const relayIncomingFilesRef = useRef(new Map());
  const syncedWallpaperRef = useRef(null);
  const messagesRef = useRef([]);
  const roomNameRef = useRef('');
  const currentThemeRef = useRef('sapphire');
  const wallpaperSettingsRef = useRef({
    wallpaperType: 'doodles',
    customWallpaper: null,
    wallpaperOpacity: 18,
    wallpaperBlur: false
  });
  const sendQueueRef = useRef([]);
  const isSendingFileRef = useRef(false);
  const processSendQueueRef = useRef(null);
  const outgoingBatchesRef = useRef(new Map());
  const acceptedIncomingBatchesRef = useRef(new Map());
  const peersRef = useRef([]);
  const departedPeersRef = useRef(new Set());
  const knownPeersRef = useRef(new Set());
  const visitedRoomsRef = useRef(new Set());
  const lastSelfJoinRef = useRef(0);

  useEffect(() => {
    peersRef.current = peers;
  }, [peers]);

  useEffect(() => {
    syncedWallpaperRef.current = syncedWallpaper;
  }, [syncedWallpaper]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    roomNameRef.current = roomName;
  }, [roomName]);

  useEffect(() => {
    currentThemeRef.current = currentTheme;
  }, [currentTheme]);

  useEffect(() => {
    wallpaperSettingsRef.current = {
      wallpaperType,
      customWallpaper,
      wallpaperOpacity,
      wallpaperBlur
    };
  }, [wallpaperType, customWallpaper, wallpaperOpacity, wallpaperBlur]);

  // Handle mobile visual viewport & virtual keyboard sticking (WhatsApp-like layout)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const updateVisualViewport = () => {
      const vv = window.visualViewport;
      const height = vv ? vv.height : window.innerHeight;
      const offsetTop = vv ? vv.offsetTop : 0;
      const keyboardHeight = Math.max(0, window.innerHeight - height);
      const isKeyboardOpen = keyboardHeight > 100;

      document.documentElement.style.setProperty('--visual-viewport-height', `${height}px`);
      document.documentElement.style.setProperty('--visual-viewport-top', `${offsetTop}px`);
      document.documentElement.style.setProperty('--keyboard-height', `${keyboardHeight}px`);

      document.documentElement.classList.toggle('keyboard-open', isKeyboardOpen);
      document.body.classList.toggle('keyboard-open', isKeyboardOpen);

      // Lock window scroll at 0, 0 to prevent mobile browser rubber-banding/shifting
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }
    };

    updateVisualViewport();

    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', updateVisualViewport);
      window.visualViewport.addEventListener('scroll', updateVisualViewport);
    }
    window.addEventListener('resize', updateVisualViewport);
    window.addEventListener('orientationchange', updateVisualViewport);

    return () => {
      if (window.visualViewport) {
        window.visualViewport.removeEventListener('resize', updateVisualViewport);
        window.visualViewport.removeEventListener('scroll', updateVisualViewport);
      }
      window.removeEventListener('resize', updateVisualViewport);
      window.removeEventListener('orientationchange', updateVisualViewport);
    };
  }, []);

  // 1. Initialize Profile, Theme & URL Room Params (including 1-scan QR auto join)
  useEffect(() => {
    const profile = getOrCreatePeerProfile();
    setUserProfile(profile);
    setSoundMuted(sounds.isMuted());

    if (typeof window !== 'undefined') {
      let savedTheme = localStorage.getItem('intekchat_theme') || 'sapphire';
      const validThemes = ['sapphire', 'silk', 'cyberpunk', 'amber', 'amethyst', 'emerald', 'obsidian', 'frost'];
      if (!validThemes.includes(savedTheme)) {
        savedTheme = 'sapphire';
        localStorage.setItem('intekchat_theme', 'sapphire');
      }
      setCurrentTheme(savedTheme);
      document.documentElement.setAttribute('data-theme', savedTheme);

      // Load saved wallpaper settings
      const savedWallType = localStorage.getItem('intekchat_wallpaper_type');
      if (savedWallType !== null) setWallpaperType(savedWallType);
      const savedCustom = localStorage.getItem('intekchat_wallpaper_custom');
      if (savedCustom) setCustomWallpaper(savedCustom);
      const savedOpacity = localStorage.getItem('intekchat_wallpaper_opacity');
      if (savedOpacity) setWallpaperOpacity(Number(savedOpacity));
      const savedBlur = localStorage.getItem('intekchat_wallpaper_blur');
      if (savedBlur !== null) setWallpaperBlur(savedBlur === 'true');

      const params = new URLSearchParams(window.location.search);
      const roomParam = params.get('room');
      const pairParam = params.get('pair');
      const pwdParam = params.get('pwd') || params.get('pass') || params.get('password');
      let hashPwd = '';
      if (window.location.hash) {
        const hashMatch = window.location.hash.match(/(?:#|&)pwd=([^&]+)/);
        if (hashMatch) hashPwd = decodeURIComponent(hashMatch[1]);
      }
      const initialPwd = (pwdParam || hashPwd || '').trim();

      if (pairParam) {
        const cleanPair = pairParam.trim().toLowerCase();
        setDropPairId(cleanPair);
        // Do not overwrite roomName with peer ID: pairParam is for IntekDrop direct peer pairing
        setActiveTab('drop');
      } else if (roomParam) {
        const cleanRoom = roomParam.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
        setRoomName(cleanRoom);
        setDropPairId(cleanRoom);
        if (initialPwd) {
          setRoomPassword(initialPwd);
          setIsRoomProtected(true);
        }
        setActiveTab('chat');
        if (roomParam !== cleanRoom) {
          try {
            const url = new URL(window.location.href);
            url.searchParams.set('room', cleanRoom);
            url.searchParams.set('tab', 'chat');
            window.history.replaceState({}, '', url.toString());
          } catch {}
        }
      } else {
        setDropPairId('');
        setRoomName('');
      }

      // Domain-aware default tab check (intekchat -> chat, intekdrop -> drop)
      let defaultTabForDomain = 'drop';
      const host = window.location.hostname.toLowerCase();
      if (host.includes('intekchat') || host.includes('chat')) {
        defaultTabForDomain = 'chat';
      } else if (host.includes('intekdrop') || host.includes('drop')) {
        defaultTabForDomain = 'drop';
      }

      const tabParam = params.get('tab');
      if (tabParam === 'chat' || tabParam === 'drop') {
        setActiveTab(tabParam);
      } else if (pairParam) {
        setActiveTab('drop');
      } else if (roomParam) {
        setActiveTab('chat');
      } else if (window.location.hash === '#chat') {
        setActiveTab('chat');
      } else if (window.location.hash === '#drop') {
        setActiveTab('drop');
      } else {
        setActiveTab(defaultTabForDomain);
      }
    }
  }, []);

  // Sync document title dynamically with active domain & view
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const host = window.location.hostname.toLowerCase();
    const isDropHost = host.includes('intekdrop') || host.includes('drop');
    if (activeTab === 'drop' || isDropHost) {
      document.title = activeTab === 'chat'
        ? 'intekchat | Private Encrypted Room Chat'
        : 'intekdrop | Direct P2P File Sharing & Local Drop';
    } else {
      document.title = activeTab === 'drop'
        ? 'intekdrop | High-Speed File Transfer'
        : 'intekchat | Next-Gen File Sharing & Private Encrypted Chat';
    }
  }, [activeTab]);

  const handleSelectTheme = (themeName) => {
    setCurrentTheme(themeName);
    if (typeof window !== 'undefined') {
      localStorage.setItem('intekchat_theme', themeName);
      document.documentElement.setAttribute('data-theme', themeName);
    }
  };

  const handleSelectWallpaper = (type) => {
    setWallpaperType(type);
    if (typeof window !== 'undefined') {
      localStorage.setItem('intekchat_wallpaper_type', type);
    }
  };

  const handleUploadCustomWallpaper = (dataUrl) => {
    setCustomWallpaper(dataUrl);
    setWallpaperType('custom');
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('intekchat_wallpaper_custom', dataUrl);
        localStorage.setItem('intekchat_wallpaper_type', 'custom');
      } catch (e) {
        console.warn('LocalStorage save custom wallpaper error:', e);
      }
    }
  };

  const handleClearCustomWallpaper = () => {
    setCustomWallpaper(null);
    setWallpaperType('none');
    if (typeof window !== 'undefined') {
      localStorage.removeItem('intekchat_wallpaper_custom');
      localStorage.setItem('intekchat_wallpaper_type', 'none');
    }
  };

  const handleChangeWallpaperOpacity = (val) => {
    setWallpaperOpacity(val);
    if (typeof window !== 'undefined') {
      localStorage.setItem('intekchat_wallpaper_opacity', String(val));
    }
  };

  const handleToggleWallpaperBlur = (val) => {
    setWallpaperBlur(val);
    if (typeof window !== 'undefined') {
      localStorage.setItem('intekchat_wallpaper_blur', String(val));
    }
  };

  const handleOpenAppearance = (tab = 'theme') => {
    sounds.playClick();
    setAppearanceInitialTab(tab);
    setIsAppearanceModalOpen(true);
  };

  // Seamless Tab Switcher: Keeps P2P & Chat connected, syncs browser URL state
  const handleSwitchTab = (newTab) => {
    setActiveTab(newTab);
    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set('tab', newTab);
        if (newTab === 'drop') {
          // When switching to IntekDrop, clean room/pwd so address bar shows clean P2P pairing
          url.searchParams.delete('room');
          url.searchParams.delete('pwd');
          if (dropPairId) {
            url.searchParams.set('pair', dropPairId);
          } else {
            url.searchParams.delete('pair');
          }
        } else {
          // When switching to IntekChat, clean pair so address bar reflects chat room
          url.searchParams.delete('pair');
          if (roomName) {
            url.searchParams.set('room', roomName);
            if (isRoomProtected && roomPassword) {
              url.searchParams.set('pwd', roomPassword);
            }
          } else {
            url.searchParams.delete('room');
            url.searchParams.delete('pwd');
          }
        }
        window.history.replaceState({}, '', url.toString());
      } catch (err) {
        console.warn('Failed to update URL on tab switch:', err);
      }
    }
  };

  // Restore room messages from localStorage on mount or room change (preserves chat on refresh)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const storageKey = getRoomStorageKey(roomName);
    try {
      const saved = localStorage.getItem(storageKey);
      let list = [];
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          list = parsed;
        }
      }

      // If in a custom room, show self join / rejoin message
      if (roomName && roomName.trim()) {
        const now = Date.now();
        // Prevent duplicate self-join message within 6 seconds
        if (now - lastSelfJoinRef.current > 6000) {
          lastSelfJoinRef.current = now;
          const isRejoin = list.length > 0 || visitedRoomsRef.current.has(roomName);
          visitedRoomsRef.current.add(roomName);

          const selfJoinMsg = {
            id: `sys-self-join-${now}-${Math.random().toString(36).substring(2, 6)}`,
            system: true,
            action: 'join',
            timestamp: now,
            text: isRejoin
              ? `⚡ You rejoined room #${roomName}`
              : `✨ You joined room #${roomName}`,
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          };

          const lastMsg = list[list.length - 1];
          if (!lastMsg || !lastMsg.id?.startsWith('sys-self-join') || (now - (lastMsg.timestamp || 0) > 6000)) {
            list = [...list, selfJoinMsg];
          }
        }
      }

      setMessages(list);
    } catch (e) {
      console.warn('Failed to restore messages from localStorage:', e);
    }
  }, [roomName]);

  // Persist messages in localStorage until user explicitly clears chat
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const storageKey = getRoomStorageKey(roomName);
    try {
      if (!messages || messages.length === 0) return;
      // Strip out large dataUrls (> 400KB) to prevent localStorage quota errors
      const sanitized = messages.slice(-250).map((m) => {
        if (m.dataUrl && m.dataUrl.length > 400000) {
          return { ...m, dataUrl: '' };
        }
        return m;
      });
      localStorage.setItem(storageKey, JSON.stringify(sanitized));
    } catch (e) {
      console.warn('Failed to save messages to localStorage:', e);
    }
  }, [messages, roomName]);

  // 2. Initialize E2EE Cryptographic Key whenever Room or Password Changes
  useEffect(() => {
    async function setupCrypto() {
      try {
        const secret = roomPassword 
          ? `${roomName || 'intekchat-local-wifi-default'}:${roomPassword}` 
          : (roomName || 'intekchat-local-wifi-default');
        const key = await deriveKey(secret);
        cryptoKeyRef.current = key;
      } catch (err) {
        console.error('Failed to derive encryption key:', err);
      }
    }
    setupCrypto();
  }, [roomName, roomPassword]);

  // Incoming typing status handler
  const handleIncomingTyping = useCallback(({ isTyping, senderId, senderName }) => {
    if (!senderId || senderId === userProfile?.id) return;
    setTypingUsers((prev) => {
      const filtered = prev.filter((u) => u.id !== senderId);
      if (isTyping) {
        return [...filtered, { id: senderId, name: senderName || 'Peer', timestamp: Date.now() }];
      }
      return filtered;
    });
  }, [userProfile?.id]);

  // Incoming message seen receipt handler
  const handleIncomingMessageSeen = useCallback(({ messageIds, readerId, readerName }) => {
    if (!Array.isArray(messageIds) || messageIds.length === 0) return;
    setMessages((prev) => {
      let changed = false;
      const next = prev.map((msg) => {
        if (messageIds.includes(msg.id)) {
          changed = true;
          const currentSeenBy = msg.seenBy || [];
          const newSeenBy = readerName && !currentSeenBy.includes(readerName)
            ? [...currentSeenBy, readerName]
            : currentSeenBy;
          return { ...msg, seen: true, seenBy: newSeenBy };
        }
        return msg;
      });
      return changed ? next : prev;
    });
  }, []);

  // Incoming room wallpaper sync handler
  const handleIncomingRoomWallpaper = useCallback((wallpaperPayload) => {
    if (!wallpaperPayload) return;
    setSyncedWallpaper((prev) => {
      // Deduplicate if already applied this exact sync event
      if (
        prev &&
        prev.timestamp &&
        wallpaperPayload.timestamp &&
        prev.timestamp === wallpaperPayload.timestamp &&
        prev.senderId === wallpaperPayload.senderId
      ) {
        return prev;
      }
      sounds.playSuccess();
      const wallTitle = wallpaperPayload.wallpaperType === 'custom'
        ? 'Custom Photo'
        : (wallpaperPayload.wallpaperType === 'none' ? 'Clean Solid' : wallpaperPayload.wallpaperType || 'Preset');

      // Do not duplicate if this is our own broadcast echoed back
      if (userProfile?.id && wallpaperPayload.senderId === userProfile.id) {
        return wallpaperPayload;
      }

      if (wallpaperPayload.wallpaperType) {
        setWallpaperType(wallpaperPayload.wallpaperType);
      }
      if (wallpaperPayload.customImage !== undefined) {
        setCustomWallpaper(wallpaperPayload.customImage);
      }
      if (typeof wallpaperPayload.opacity === 'number') {
        setWallpaperOpacity(wallpaperPayload.opacity);
      }
      if (typeof wallpaperPayload.blur === 'boolean') {
        setWallpaperBlur(wallpaperPayload.blur);
      }

      setMessages((mPrev) => [
        ...mPrev,
        {
          id: `sys-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          system: true,
          text: `🎨 ${wallpaperPayload.senderName || 'Someone'} set wallpaper: "${wallTitle}"`,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }
      ]);
      return wallpaperPayload;
    });
  }, [userProfile]);

  // Send active room state (messages, wallpaper, theme) to newly joined or requesting peer
  const sendRoomStateToPeer = useCallback(async (targetPeerId) => {
    if (!targetPeerId) return;

    const currentMsgs = messagesRef.current || [];
    // Sanitize messages: exclude huge media attachments to ensure fast sync
    const sanitizedMsgs = currentMsgs.slice(-100).map((m) => {
      if (m.dataUrl && m.dataUrl.length > 250000) {
        return { ...m, dataUrl: '' };
      }
      return m;
    });

    const activeWall = wallpaperSettingsRef.current;
    let customImageToSend = activeWall?.customWallpaper || null;
    if (activeWall?.wallpaperType === 'custom' && customImageToSend && customImageToSend.length > 70000) {
      try {
        customImageToSend = await compressWallpaperImage(customImageToSend, 800, 0.65);
      } catch (e) {}
    }

    const syncPayload = {
      messages: sanitizedMsgs,
      wallpaper: {
        wallpaperType: activeWall?.wallpaperType || 'doodles',
        customImage: activeWall?.wallpaperType === 'custom' ? customImageToSend : null,
        opacity: typeof activeWall?.wallpaperOpacity === 'number' ? activeWall.wallpaperOpacity : 18,
        blur: Boolean(activeWall?.wallpaperBlur)
      },
      theme: currentThemeRef.current || 'sapphire',
      roomName: roomNameRef.current,
      senderId: userProfile?.id,
      senderName: userProfile?.name || 'Peer',
      timestamp: Date.now()
    };

    let payloadToSend = syncPayload;
    if (cryptoKeyRef.current) {
      try {
        const encrypted = await encryptPayload(syncPayload, cryptoKeyRef.current);
        if (encrypted) payloadToSend = encrypted;
      } catch (err) {
        console.warn('Failed to encrypt room-state-sync:', err);
      }
    }

    // 1. Send via direct WebRTC DataChannel if open
    let sentDirect = false;
    if (webrtcRef.current) {
      sentDirect = webrtcRef.current.sendRoomStateSyncToPeer(targetPeerId, payloadToSend);
    }

    // 2. Also send via signaling relay if direct channel wasn't open or to guarantee delivery
    if (!sentDirect && socketRef.current) {
      try {
        socketRef.current.emit('e2ee-relay', {
          to: targetPeerId,
          type: 'room-state-sync',
          payload: payloadToSend
        });
      } catch (e) {}
    }
  }, [userProfile]);

  // Handle incoming room state sync when joining an existing room
  const handleIncomingRoomStateSync = useCallback(async (payload, fromPeerId) => {
    if (!payload) return;
    let data = payload;
    if (typeof payload === 'string' || (payload.ciphertext && payload.iv)) {
      try {
        const decrypted = await decryptPayload(payload, cryptoKeyRef.current);
        if (decrypted) data = decrypted;
      } catch (err) {
        console.warn('Failed to decrypt room-state-sync:', err);
        return;
      }
    }

    if (!data) return;

    // 1. Inherit Wallpaper
    if (data.wallpaper) {
      const wall = data.wallpaper;
      if (wall.wallpaperType) {
        setWallpaperType(wall.wallpaperType);
        try { localStorage.setItem('intekchat_wallpaper_type', wall.wallpaperType); } catch {}
      }
      if (wall.customImage !== undefined) {
        setCustomWallpaper(wall.customImage);
        try {
          if (wall.customImage) localStorage.setItem('intekchat_wallpaper_custom', wall.customImage);
          else localStorage.removeItem('intekchat_wallpaper_custom');
        } catch {}
      }
      if (typeof wall.opacity === 'number') {
        setWallpaperOpacity(wall.opacity);
        try { localStorage.setItem('intekchat_wallpaper_opacity', String(wall.opacity)); } catch {}
      }
      if (typeof wall.blur === 'boolean') {
        setWallpaperBlur(wall.blur);
        try { localStorage.setItem('intekchat_wallpaper_blur', String(wall.blur)); } catch {}
      }
      setSyncedWallpaper(wall);
    }

    // 2. Inherit Theme
    if (data.theme) {
      const validThemes = ['sapphire', 'silk', 'cyberpunk', 'amber', 'amethyst', 'emerald', 'obsidian', 'frost'];
      if (validThemes.includes(data.theme)) {
        setCurrentTheme(data.theme);
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem('intekchat_theme', data.theme);
            document.documentElement.setAttribute('data-theme', data.theme);
          } catch {}
        }
      }
    }

    // 3. Inherit Chat Messages
    if (Array.isArray(data.messages) && data.messages.length > 0) {
      setMessages((prev) => {
        const existingIds = new Set(prev.map((m) => m.id));
        const incoming = data.messages.filter((m) => m && m.id && !existingIds.has(m.id));
        if (incoming.length === 0) return prev;

        const combined = [...prev, ...incoming].sort((a, b) => {
          const timeA = a.timestamp || 0;
          const timeB = b.timestamp || 0;
          return timeA - timeB;
        });

        if (typeof window !== 'undefined' && roomNameRef.current) {
          try {
            const sanitized = combined.slice(-250).map((m) => {
              if (m.dataUrl && m.dataUrl.length > 400000) {
                return { ...m, dataUrl: '' };
              }
              return m;
            });
            localStorage.setItem(getRoomStorageKey(roomNameRef.current), JSON.stringify(sanitized));
          } catch {}
        }

        sounds.playMessage();
        return combined;
      });
    }
  }, []);

  // Auto-clean expired typing indicators
  useEffect(() => {
    const interval = setInterval(() => {
      const now = Date.now();
      setTypingUsers((prev) => {
        const stillActive = prev.filter((u) => now - u.timestamp < 3500);
        return stillActive.length === prev.length ? prev : stillActive;
      });
    }, 1500);
    return () => clearInterval(interval);
  }, []);

  // 3. Connect to Signaling Server & WebRTC Manager (Hybrid: Local Socket.IO + Cloud Fallback)
  useEffect(() => {
    if (!userProfile) return;

    let activeSignaling = null;
    let customServerUrl = undefined;
    if (typeof window !== 'undefined') {
      const storedUrl = localStorage.getItem('intekchat_signaling_url');
      if (storedUrl) customServerUrl = storedUrl;
      else if (process.env.NEXT_PUBLIC_SIGNALING_SERVER) customServerUrl = process.env.NEXT_PUBLIC_SIGNALING_SERVER;
    }

    const isVercel = typeof window !== 'undefined' && 
      (window.location.hostname.endsWith('vercel.app') || window.location.hostname.includes('vercel'));

    let socket = null;
    let usingCloudFallback = false;

    const setupSignalingListeners = (signaling) => {
      socketRef.current = signaling;

      // Handle room password protection required from server
      signaling.on('room-password-required', ({ room, isProtected, reason }) => {
        setIsRoomProtected(true);
        setPendingRoom(room);
        setPasswordPromptError(reason || 'This room is password-protected. Enter password to unlock.');
        setIsPasswordPromptOpen(true);
      });

      // Room Peers Update
      signaling.on('room-peers', ({ peers: initialPeers, selfId, isProtected, totalCount, autoDeleteExpiresAt: serverExpiresAt }) => {
        if (typeof isProtected === 'boolean') {
          setIsRoomProtected(isProtected);
        }
        if (typeof serverExpiresAt === 'number') {
          setAutoDeleteExpiresAt(serverExpiresAt);
          if (typeof window !== 'undefined' && roomNameRef.current) {
            try {
              localStorage.setItem(`intekchat_room_expires_${roomNameRef.current}`, String(serverExpiresAt));
            } catch {}
          }
        }
        const filtered = (initialPeers || []).filter((p) => p.id !== selfId);
        setPeers(filtered);
        setTotalParticipants(typeof totalCount === 'number' ? totalCount : filtered.length + 1);

        // If joining an existing room where other peers are already present, request room state (chats, wallpaper, theme)
        if (filtered.length > 0) {
          const hostPeer = filtered[0];
          try {
            signaling.emit('e2ee-relay', {
              to: hostPeer.id,
              type: 'request-room-sync'
            });
          } catch (e) {}
        }

        // Snapdrop deterministic single-offerer:
        // Only initiate offer if our ID is greater than remote peer's ID to prevent glare and collisions
        const mySignalingId = selfId || signaling.id || signaling.selfId || userProfile?.id || '';
        filtered.forEach((p) => {
          if (p.id && mySignalingId && mySignalingId > p.id) {
            webrtcRef.current?.connectToPeer(p.id);
          }
        });
      });

      signaling.on('room-count-update', ({ totalCount }) => {
        if (typeof totalCount === 'number') {
          setTotalParticipants(totalCount);
        }
      });

      signaling.on('peer-joined', (newPeer) => {
        sounds.playJoin();
        const peerId = newPeer?.id;
        const peerName = newPeer?.name || 'A participant';
        const isRejoin = Boolean(newPeer?.isRejoin || (peerId && departedPeersRef.current.has(peerId)));

        if (peerId) {
          departedPeersRef.current.delete(peerId);
          knownPeersRef.current.add(peerId);
        }

        setPeers((prev) => {
          const exists = prev.some((p) => p.id === peerId);
          const next = exists
            ? prev.map((p) => (p.id === peerId ? { ...p, ...newPeer } : p))
            : [...prev, newPeer];
          setTotalParticipants(next.length + 1);
          return next;
        });

        // Always display join / rejoin notification in room chat (unless it's an internal welcome reply)
        if (!newPeer?.isWelcome) {
          setMessages((mPrev) => {
            // Deduplicate within 4 seconds for the same peer to prevent duplicate packets
            const recentJoin = mPrev.slice(-4).find(
              (m) => m.system && m.peerId === peerId && m.action === 'join' && (Date.now() - (m.timestamp || 0) < 4000)
            );
            if (recentJoin) return mPrev;

            return [
              ...mPrev,
              {
                id: `sys-join-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
                system: true,
                action: 'join',
                peerId: peerId,
                timestamp: Date.now(),
                text: isRejoin
                  ? `⚡ ${peerName} rejoined the room`
                  : `✨ ${peerName} joined the room`,
                time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
              }
            ];
          });
        }

        // Connect to newly joined peer (deterministic single offerer)
        const mySignalingId = signaling.id || signaling.selfId || userProfile?.id || '';
        if (newPeer.id && mySignalingId && mySignalingId > newPeer.id) {
          webrtcRef.current?.connectToPeer(newPeer.id);
        }
        // Send full active room state (messages, wallpaper, theme) to newly joined peer
        if (newPeer.id) {
          sendRoomStateToPeer(newPeer.id);
        }
      });

      signaling.on('peer-updated', (updatedPeer) => {
        setPeers((prev) =>
          prev.map((p) => (p.id === updatedPeer.id ? updatedPeer : p))
        );
      });

      signaling.on('peer-left', ({ id }) => {
        sounds.playLeave();
        if (id) {
          departedPeersRef.current.add(id);
        }
        setPeers((prev) => {
          const departingPeer = prev.find((p) => p.id === id);
          const next = prev.filter((p) => p.id !== id);
          setTotalParticipants(Math.max(1, next.length + 1));
          if (departingPeer) {
            setMessages((mPrev) => [
              ...mPrev,
              {
                id: `sys-left-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
                system: true,
                action: 'leave',
                peerId: id,
                timestamp: Date.now(),
                text: `👋 ${departingPeer.name || 'A participant'} left the room`,
                time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
              }
            ]);
          }
          return next;
        });
        setActiveTransfers((prev) => {
          const next = { ...prev };
          for (const [key, val] of Object.entries(next)) {
            if (val.senderId === id || val.peerId === id) delete next[key];
          }
          return next;
        });
      });

      // Room Details Updated by Host
      signaling.on('room-details-updated', ({ oldRoom, newRoom, isProtected, message }) => {
        sounds.playSuccess();
        if (typeof window !== 'undefined' && oldRoom && newRoom) {
          try {
            const oldKey = getRoomStorageKey(oldRoom);
            const newKey = getRoomStorageKey(newRoom);
            const oldMsgs = localStorage.getItem(oldKey);
            if (oldMsgs) {
              localStorage.setItem(newKey, oldMsgs);
              localStorage.removeItem(oldKey);
            }
          } catch {}
        }
        setRoomName(newRoom);
        setIsRoomProtected(isProtected);
        if (typeof autoDeleteExpiresAt !== 'undefined') {
          setAutoDeleteExpiresAt(autoDeleteExpiresAt);
          if (typeof window !== 'undefined' && newRoom) {
            if (autoDeleteExpiresAt) {
              localStorage.setItem(`intekchat_room_expires_${newRoom}`, String(autoDeleteExpiresAt));
            } else {
              localStorage.removeItem(`intekchat_room_expires_${newRoom}`);
            }
          }
        }
        if (typeof window !== 'undefined') {
          const url = new URL(window.location.href);
          url.searchParams.set('room', newRoom);
          window.history.pushState({}, '', url.toString());
        }
        setMessages((prev) => [
          ...prev,
          {
            id: `sys-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
            system: true,
            text: message || `Room details were updated to #${newRoom}`,
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          }
        ]);
      });

      // Synchronize auto-delete timer across cloud/mesh peers
      signaling.on('room-auto-delete-synced', ({ autoDeleteExpiresAt: syncedExp }) => {
        if (syncedExp && (!autoDeleteExpiresAtRef.current || syncedExp < autoDeleteExpiresAtRef.current)) {
          setAutoDeleteExpiresAt(syncedExp);
          if (typeof window !== 'undefined' && roomNameRef.current) {
            try {
              localStorage.setItem(`intekchat_room_expires_${roomNameRef.current}`, String(syncedExp));
            } catch {}
          }
        }
      });

      // Room Deleted by Host / Moderator or Auto-Delete Expiration
      signaling.on('room-deleted', ({ room, message }) => {
        sounds.playBurn();
        const deletedRoom = (room || roomNameRef.current || '').trim().toLowerCase();
        if (deletedRoom && typeof window !== 'undefined') {
          try {
            localStorage.removeItem(getRoomStorageKey(deletedRoom));
            localStorage.removeItem(`intekchat_room_expires_${deletedRoom}`);
            localStorage.removeItem('intekchat_wallpaper_custom');
            localStorage.removeItem('intekchat_wallpaper_type');
            localStorage.removeItem('intekchat_wallpaper_opacity');
            localStorage.removeItem('intekchat_wallpaper_blur');
            const url = new URL(window.location.href);
            url.searchParams.delete('room');
            url.searchParams.delete('pwd');
            window.history.pushState({}, '', url.toString());
          } catch {}
        }
        setAutoDeleteExpiresAt(null);
        setMessages([]);
        setRoomName('');
        setRoomPassword('');
        setIsRoomProtected(false);
        setTotalParticipants(1);
        setIsRoomModalOpen(false);
        alert(message || `Room #${deletedRoom} was permanently deleted.`);
      });

      // Encrypted Relay Fallback
      signaling.on('e2ee-relay', async ({ from, payload, type }) => {
        if (type === 'chat') {
          const decrypted = await decryptPayload(payload, cryptoKeyRef.current);
          if (decrypted && decrypted.id) {
            setMessages((prev) => {
              if (prev.some((m) => m.id === decrypted.id)) return prev;
              sounds.playMessage();
              return [...prev, decrypted];
            });
          }
        } else if (type === 'clear') {
          sounds.playBurn();
          setMessages([]);
          if (typeof window !== 'undefined') {
            try {
              localStorage.removeItem(getRoomStorageKey(roomName));
            } catch {}
          }
        } else if (type === 'view-once-burned') {
          setMessages((prev) =>
            prev.map((m) => (m.id === payload.messageId ? { ...m, isBurned: true, dataUrl: '' } : m))
          );
        } else if (type === 'typing') {
          handleIncomingTyping(payload);
        } else if (type === 'message-seen') {
          handleIncomingMessageSeen(payload);
        } else if (type === 'room-wallpaper') {
          handleIncomingRoomWallpaper(payload);
        } else if (type === 'room-state-sync') {
          handleIncomingRoomStateSync(payload, from);
        } else if (type === 'request-room-sync') {
          sendRoomStateToPeer(from);
        } else if (type === 'transfer-request') {
          sounds.playJoin();
          const req = { ...payload, senderId: from };
          setIncomingTransferRequests((prev) => {
            if (prev.some((r) => r.batchId === req.batchId)) return prev;
            return [...prev, req];
          });
        } else if (type === 'transfer-cancel-request') {
          const cancelBatchId = payload?.batchId;
          if (cancelBatchId) {
            setIncomingTransferRequests((prev) => prev.filter((r) => r.batchId !== cancelBatchId));
            acceptedIncomingBatchesRef.current.delete(cancelBatchId);
            setActiveTransfers((prev) => {
              const next = { ...prev };
              delete next[cancelBatchId];
              return next;
            });
          }
        } else if (type === 'transfer-response') {
          const batchId = payload?.batchId;
          const batch = batchId ? outgoingBatchesRef.current.get(batchId) : null;
          if (batch && !batch.cancelled) {
            if (payload?.accepted) {
              setActiveTransfers((prev) => {
                if (!prev[batchId]) return prev;
                return {
                  ...prev,
                  [batchId]: {
                    ...prev[batchId],
                    status: 'transferring'
                  }
                };
              });
              sendQueueRef.current.push(batch);
              processSendQueueRef.current?.();
            } else {
              outgoingBatchesRef.current.delete(batchId);
              setActiveTransfers((prev) => {
                if (!prev[batchId]) return prev;
                return {
                  ...prev,
                  [batchId]: {
                    ...prev[batchId],
                    status: 'declined'
                  }
                };
              });
              setTimeout(() => {
                setActiveTransfers((prev) => {
                  const next = { ...prev };
                  delete next[batchId];
                  return next;
                });
              }, 3000);
            }
          }
        } else if (type === 'file-relay-start') {
          // Clean up any stale uncompleted transfer from this sender
          for (const [existingId, record] of relayIncomingFilesRef.current.entries()) {
            if (record.senderId === from) {
              if (record.watchdog) clearTimeout(record.watchdog);
              relayIncomingFilesRef.current.delete(existingId);
            }
          }

          // Initialize incoming relay transfer with 25s watchdog
          const relayRecord = {
            id: payload.id,
            batchId: payload.batchId || null,
            fileIndex: typeof payload.fileIndex === 'number' ? payload.fileIndex : 0,
            totalFiles: typeof payload.totalFiles === 'number' ? payload.totalFiles : 1,
            name: payload.name,
            size: payload.size,
            mimeType: payload.mimeType,
            totalChunks: payload.totalChunks,
            senderId: from,
            senderName: payload.senderName || 'Peer',
            chunks: [],
            receivedBytes: 0,
            startTime: Date.now(),
            lastTelemetryTime: Date.now(),
            lastTelemetryBytes: 0,
            watchdog: null
          };

          const uiKey = relayRecord.batchId && acceptedIncomingBatchesRef.current.has(relayRecord.batchId)
            ? relayRecord.batchId
            : payload.id;

          relayRecord.watchdog = setTimeout(() => {
            console.warn(`Relay transfer ${payload.id} timed out (no chunks for 25s)`);
            relayIncomingFilesRef.current.delete(payload.id);
            setActiveTransfers((prev) => {
              const next = { ...prev };
              delete next[uiKey];
              return next;
            });
          }, 25000);

          relayIncomingFilesRef.current.set(payload.id, relayRecord);
          sounds.playTransferStart();

          const batch = relayRecord.batchId ? acceptedIncomingBatchesRef.current.get(relayRecord.batchId) : null;
          setActiveTransfers((prev) => ({
            ...prev,
            [uiKey]: {
              ...(prev[uiKey] || {}),
              id: uiKey,
              direction: 'receive',
              status: 'transferring',
              fileName: payload.name,
              currentFileIndex: relayRecord.fileIndex,
              totalFiles: batch ? batch.totalFiles : relayRecord.totalFiles,
              totalBytes: batch ? batch.totalSize : payload.size,
              receivedBytes: batch ? batch.completedBytes : 0,
              progress: batch && batch.totalSize > 0 ? Math.min(100, Math.round((batch.completedBytes / batch.totalSize) * 100)) : 0,
              speed: 0,
              senderId: from
            }
          }));
        } else if (type === 'file-relay-chunk') {
          const record = relayIncomingFilesRef.current.get(payload.id);
          if (record) {
            try {
              if (
                typeof payload.index === 'number' &&
                payload.index >= 0 &&
                payload.index < (record.totalChunks || 100000)
              ) {
                // Prevent duplicate chunk count on retransmission
                if (!record.chunks[payload.index]) {
                  const binaryStr = atob(payload.chunk);
                  const len = binaryStr.length;
                  const bytes = new Uint8Array(len);
                  for (let i = 0; i < len; i++) {
                    bytes[i] = binaryStr.charCodeAt(i);
                  }
                  record.chunks[payload.index] = bytes.buffer;
                  record.receivedBytes += len;
                }
              }

              const uiKey = record.batchId && acceptedIncomingBatchesRef.current.has(record.batchId)
                ? record.batchId
                : record.id;

              // Reset watchdog timer
              if (record.watchdog) clearTimeout(record.watchdog);
              record.watchdog = setTimeout(() => {
                console.warn(`Relay transfer ${record.id} timed out (no chunks for 25s)`);
                relayIncomingFilesRef.current.delete(record.id);
                setActiveTransfers((prev) => {
                  const next = { ...prev };
                  delete next[uiKey];
                  return next;
                });
              }, 25000);

              const now = Date.now();
              if (now - record.lastTelemetryTime > 120 || record.receivedBytes >= record.size) {
                const timeDelta = (now - record.lastTelemetryTime) / 1000;
                const bytesDelta = record.receivedBytes - record.lastTelemetryBytes;
                const speed = timeDelta > 0 ? bytesDelta / timeDelta : 0;
                record.lastTelemetryTime = now;
                record.lastTelemetryBytes = record.receivedBytes;

                const batch = record.batchId ? acceptedIncomingBatchesRef.current.get(record.batchId) : null;
                const totalReceived = batch ? batch.completedBytes + record.receivedBytes : record.receivedBytes;
                const totalExpected = batch ? batch.totalSize : record.size;
                const progress = totalExpected > 0
                  ? Math.min(100, Math.round((totalReceived / totalExpected) * 100))
                  : 100;

                setActiveTransfers((prev) => {
                  if (!prev[uiKey]) return prev;
                  return {
                    ...prev,
                    [uiKey]: {
                      ...prev[uiKey],
                      receivedBytes: totalReceived,
                      progress,
                      speed
                    }
                  };
                });
              }
            } catch (err) {
              console.warn('Error processing relay chunk:', err);
            }
          }
        } else if (type === 'file-relay-done') {
          const record = relayIncomingFilesRef.current.get(payload.id);
          if (record) {
            if (record.watchdog) clearTimeout(record.watchdog);
            const validChunks = record.chunks.filter(Boolean);
            const blob = new Blob(validChunks, {
              type: record.mimeType || 'application/octet-stream'
            });
            const url = URL.createObjectURL(blob);
            sounds.playTransferComplete();

            const completedFile = {
              id: record.id,
              batchId: record.batchId,
              name: record.name,
              size: record.size,
              mimeType: record.mimeType,
              blob,
              url,
              senderId: from,
              senderName: record.senderName
            };

            const batch = record.batchId ? acceptedIncomingBatchesRef.current.get(record.batchId) : null;
            if (batch) {
              batch.completedFiles.push(completedFile);
              batch.completedBytes += record.size;

              if (batch.completedFiles.length >= batch.totalFiles) {
                setActiveTransfers((prev) => {
                  const next = { ...prev };
                  delete next[batch.batchId];
                  return next;
                });
                acceptedIncomingBatchesRef.current.delete(batch.batchId);

                if (batch.totalFiles === 1) {
                  let autoSaved = false;
                  try {
                    const a = document.createElement('a');
                    a.href = completedFile.url;
                    a.download = completedFile.name;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    autoSaved = true;
                  } catch (err) {}
                  setReceivedFileModal({ ...completedFile, autoDownloaded: autoSaved });
                } else {
                  setReceivedFileModal({
                    id: batch.batchId,
                    senderName: batch.senderName,
                    files: batch.completedFiles
                  });
                }
              }
            } else {
              setActiveTransfers((prev) => {
                const next = { ...prev };
                delete next[record.id];
                return next;
              });
              let autoSaved = false;
              try {
                const a = document.createElement('a');
                a.href = url;
                a.download = record.name;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                autoSaved = true;
              } catch (err) {}

              setReceivedFileModal({
                ...completedFile,
                autoDownloaded: autoSaved
              });
            }
            relayIncomingFilesRef.current.delete(payload.id);
          }
        } else if (type === 'file-cancel') {
          if (relayIncomingFilesRef.current.has(payload?.id)) {
            const rec = relayIncomingFilesRef.current.get(payload.id);
            if (rec?.watchdog) clearTimeout(rec.watchdog);
            const uiKey = rec?.batchId && acceptedIncomingBatchesRef.current.has(rec.batchId)
              ? rec.batchId
              : payload.id;
            if (rec?.batchId) acceptedIncomingBatchesRef.current.delete(rec.batchId);
            relayIncomingFilesRef.current.delete(payload.id);
            setActiveTransfers((prev) => {
              const next = { ...prev };
              delete next[uiKey];
              return next;
            });
          }
        }
      });
    };

    const initWebRTC = (signaling) => {
      const webrtc = new WebRTCManager(signaling, userProfile, {
        onChannelOpen: (peerId) => {
          sounds.playJoin();
          // Send complete room state (messages, wallpaper, theme) to the newly connected peer
          sendRoomStateToPeer(peerId);
        },
        onFileTransferStart: (meta) => {
          const batch = meta.batchId ? acceptedIncomingBatchesRef.current.get(meta.batchId) : null;
          const uiKey = batch ? meta.batchId : meta.id;
          setActiveTransfers((prev) => ({
            ...prev,
            [uiKey]: {
              ...(prev[uiKey] || {}),
              id: uiKey,
              direction: 'receive',
              status: 'transferring',
              fileName: meta.name,
              currentFileIndex: typeof meta.fileIndex === 'number' ? meta.fileIndex : 0,
              totalFiles: batch ? batch.totalFiles : (meta.totalFiles || 1),
              totalBytes: batch ? batch.totalSize : meta.size,
              receivedBytes: batch ? batch.completedBytes : 0,
              progress: batch && batch.totalSize > 0
                ? Math.min(100, Math.round((batch.completedBytes / batch.totalSize) * 100))
                : 0,
              speed: 0,
              senderId: meta.senderId
            }
          }));
        },
        onTransferProgress: (progressData) => {
          const batch = progressData.batchId ? acceptedIncomingBatchesRef.current.get(progressData.batchId) : null;
          const uiKey = batch ? progressData.batchId : progressData.id;
          const totalReceived = batch ? batch.completedBytes + progressData.receivedBytes : progressData.receivedBytes;
          const totalExpected = batch ? batch.totalSize : progressData.totalBytes;
          const progress = totalExpected > 0
            ? Math.min(100, Math.round((totalReceived / totalExpected) * 100))
            : 100;

          setActiveTransfers((prev) => {
            if (!prev[uiKey]) return prev;
            return {
              ...prev,
              [uiKey]: {
                ...prev[uiKey],
                fileName: progressData.fileName || prev[uiKey].fileName,
                receivedBytes: totalReceived,
                totalBytes: totalExpected,
                progress,
                speed: progressData.speed
              }
            };
          });
        },
        onFileTransferComplete: (completedFile) => {
          const batch = completedFile.batchId ? acceptedIncomingBatchesRef.current.get(completedFile.batchId) : null;
          if (batch) {
            batch.completedFiles.push(completedFile);
            batch.completedBytes += completedFile.size;

            if (batch.completedFiles.length >= batch.totalFiles) {
              setActiveTransfers((prev) => {
                const next = { ...prev };
                delete next[batch.batchId];
                return next;
              });
              acceptedIncomingBatchesRef.current.delete(batch.batchId);

              if (batch.totalFiles === 1) {
                let autoSaved = false;
                try {
                  const a = document.createElement('a');
                  a.href = completedFile.url;
                  a.download = completedFile.name;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  autoSaved = true;
                } catch (err) {
                  console.warn('Auto download error:', err);
                }
                setReceivedFileModal({
                  ...completedFile,
                  autoDownloaded: autoSaved
                });
              } else {
                setReceivedFileModal({
                  id: batch.batchId,
                  senderName: batch.senderName,
                  files: batch.completedFiles
                });
              }
            }
            return;
          }

          setActiveTransfers((prev) => {
            const next = { ...prev };
            delete next[completedFile.id];
            return next;
          });

          // Snapdrop-style instant auto-download directly to disk
          let autoSaved = false;
          try {
            const a = document.createElement('a');
            a.href = completedFile.url;
            a.download = completedFile.name;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            autoSaved = true;
          } catch (err) {
            console.warn('Auto download error:', err);
          }

          setReceivedFileModal({
            ...completedFile,
            autoDownloaded: autoSaved
          });
        },
        onFileTransferCancel: (transferId) => {
          setActiveTransfers((prev) => {
            const next = { ...prev };
            delete next[transferId];
            return next;
          });
        },
        onChatMessage: async (encryptedPayload, fromPeerId) => {
          const decrypted = await decryptPayload(encryptedPayload, cryptoKeyRef.current);
          if (decrypted && decrypted.id) {
            setMessages((prev) => {
              if (prev.some((m) => m.id === decrypted.id)) return prev;
              sounds.playMessage();
              return [...prev, decrypted];
            });
          }
        },
        onChatClear: () => {
          sounds.playBurn();
          setMessages([]);
          if (typeof window !== 'undefined') {
            try {
              localStorage.removeItem(getRoomStorageKey(roomName));
            } catch {}
          }
        },
        onViewOnceBurned: (messageId) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === messageId ? { ...m, isBurned: true, dataUrl: '' } : m))
          );
        },
        onTyping: (data) => {
          handleIncomingTyping(data);
        },
        onMessageSeen: (data) => {
          handleIncomingMessageSeen(data);
        },
        onRoomWallpaper: (payload) => {
          handleIncomingRoomWallpaper(payload);
        },
        onRoomStateSync: (payload, fromPeerId) => {
          handleIncomingRoomStateSync(payload, fromPeerId);
        },
        onRequestRoomSync: (fromPeerId) => {
          sendRoomStateToPeer(fromPeerId);
        }
      });
      webrtcRef.current = webrtc;
    };

    // Unified signaling network: IntekDrop uses shared radar mesh room so all devices discover each other!
    const effectiveRoom = (activeTab === 'chat'
      ? (roomName ? roomName.trim().toLowerCase().replace(/\s+/g, '-') : 'intekchat-lobby')
      : 'intekdrop-network'
    );

    // If on Vercel and no custom server URL configured, use CloudSignalingAdapter directly
    if (isVercel && !customServerUrl) {
      usingCloudFallback = true;
      activeSignaling = new CloudSignalingAdapter(effectiveRoom, userProfile, {
        autoDeleteExpiresAt: autoDeleteExpiresAtRef.current
      });
      initWebRTC(activeSignaling);
      setupSignalingListeners(activeSignaling);
    } else {
      // Connect to local or custom Socket.IO signaling server
      socket = io(customServerUrl || undefined, {
        transports: ['websocket', 'polling'],
        reconnectionAttempts: 5,
        timeout: 4000
      });
      activeSignaling = socket;
      initWebRTC(activeSignaling);
      setupSignalingListeners(activeSignaling);

      socket.on('connect', async () => {
        let passwordHash = null;
        if (roomPassword && isRoomProtected) {
          try {
            passwordHash = await hashPassword(roomPassword);
          } catch (err) {
            console.error('Failed to hash room password:', err);
          }
        }
        socket.emit('join-network', {
          room: effectiveRoom,
          passwordHash,
          peerInfo: userProfile,
          autoDeleteExpiresAt: autoDeleteExpiresAtRef.current
        });
      });

      // If socket.io fails to connect, automatically fall back to cloud signaling
      const fallbackTimer = setTimeout(() => {
        if (!socket.connected && !usingCloudFallback) {
          usingCloudFallback = true;
          try { socket.disconnect(); } catch {}
          activeSignaling = new CloudSignalingAdapter(effectiveRoom, userProfile, {
            autoDeleteExpiresAt: autoDeleteExpiresAtRef.current
          });
          initWebRTC(activeSignaling);
          setupSignalingListeners(activeSignaling);
        }
      }, 4000);

      socket.on('connect_error', () => {
        if (!socket.connected && !usingCloudFallback) {
          usingCloudFallback = true;
          clearTimeout(fallbackTimer);
          try { socket.disconnect(); } catch {}
          activeSignaling = new CloudSignalingAdapter(effectiveRoom, userProfile, {
            autoDeleteExpiresAt: autoDeleteExpiresAtRef.current
          });
          initWebRTC(activeSignaling);
          setupSignalingListeners(activeSignaling);
        }
      });
    }

    return () => {
      webrtcRef.current?.destroy();
      activeSignaling?.disconnect?.();
    };
  }, [userProfile, dropPairId, roomName, roomPassword, activeTab]);

  // Handle Profile Update
  const handleUpdateProfile = (updatedProfile) => {
    setUserProfile(updatedProfile);
    if (socketRef.current) {
      socketRef.current.emit('update-profile', updatedProfile);
    }
    if (webrtcRef.current) {
      webrtcRef.current.updateSelfPeer(updatedProfile);
    }
  };

  const handleOpenRoomModal = (tab = null) => {
    setRoomModalInitialTab(tab || (roomName ? 'edit' : 'create'));
    setIsRoomModalOpen(true);
  };

  const handleOpenEditRoom = () => {
    setRoomModalInitialTab('edit');
    setIsRoomModalOpen(true);
  };

  // Handle Joining / Creating Room
  const handleCreateOrJoinRoom = (newRoom, password = '', autoDeleteMinutes = 0) => {
    const cleanRoom = (newRoom || '').trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
    
    // Auto-Delete Lifetime
    if (typeof autoDeleteMinutes === 'number' && autoDeleteMinutes > 0) {
      const exp = Date.now() + autoDeleteMinutes * 60 * 1000;
      setAutoDeleteExpiresAt(exp);
      if (typeof window !== 'undefined' && cleanRoom) {
        try {
          localStorage.setItem(`intekchat_room_expires_${cleanRoom}`, String(exp));
        } catch {}
      }
    } else {
      let foundExp = null;
      if (typeof window !== 'undefined' && cleanRoom) {
        try {
          const saved = localStorage.getItem(`intekchat_room_expires_${cleanRoom}`);
          if (saved) {
            const p = parseInt(saved, 10);
            if (p > Date.now()) foundExp = p;
            else localStorage.removeItem(`intekchat_room_expires_${cleanRoom}`);
          }
        } catch {}
      }
      setAutoDeleteExpiresAt(foundExp);
    }

    // Clean previous room state so every new room starts completely fresh
    setMessages([]);
    setWallpaperType('doodles');
    setCustomWallpaper(null);
    setWallpaperOpacity(18);
    setWallpaperBlur(false);
    setSyncedWallpaper(null);
    syncedWallpaperRef.current = null;
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('intekchat_wallpaper_custom');
        localStorage.removeItem('intekchat_wallpaper_type');
        localStorage.removeItem('intekchat_wallpaper_opacity');
        localStorage.removeItem('intekchat_wallpaper_blur');
      } catch {}
    }

    if (cleanRoom && cleanRoom === roomName) {
      const storageKey = getRoomStorageKey(cleanRoom);
      let list = [];
      try {
        const saved = localStorage.getItem(storageKey);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) list = parsed;
        }
      } catch {}
      const now = Date.now();
      const rejoinMsg = {
        id: `sys-self-join-${now}-${Math.random().toString(36).substring(2, 6)}`,
        system: true,
        action: 'join',
        timestamp: now,
        text: `⚡ You rejoined room #${cleanRoom}`,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      setMessages([...list, rejoinMsg]);
    } else {
      setMessages([]);
      setRoomName(cleanRoom);
    }
    setRoomPassword(password || '');
    setIsRoomProtected(!!password);
    setTotalParticipants(1);
    setActiveTab('chat');
    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set('tab', 'chat');
        if (cleanRoom) {
          url.searchParams.set('room', cleanRoom);
          if (password) {
            url.searchParams.set('pwd', password);
          } else {
            url.searchParams.delete('pwd');
          }
        } else {
          url.searchParams.delete('room');
          url.searchParams.delete('pwd');
        }
        url.searchParams.delete('pair');
        window.history.pushState({}, '', url.toString());
      } catch (e) {
        console.warn('URL update warning:', e);
      }
    }
    sounds.playJoin();
  };

  // Handle Joining from in-app Camera QR Scanner
  const handleJoinScannedRoom = ({ room, pwd, tab, pair }) => {
    if (pair || tab === 'drop') {
      setActiveTab('drop');
      if (pair) {
        const cleanPair = pair.trim().toLowerCase();
        setDropPairId(cleanPair);
        // Do not overwrite roomName with peer ID: pair is for IntekDrop direct peer pairing
        if (typeof window !== 'undefined') {
          const url = new URL(window.location.href);
          url.searchParams.set('tab', 'drop');
          url.searchParams.set('pair', cleanPair);
          url.searchParams.delete('room');
          url.searchParams.delete('pwd');
          window.history.pushState({}, '', url.toString());
        }
      }
      sounds.playJoin();
      return;
    }

    if (room) {
      const cleanRoom = room.trim().toLowerCase().replace(/\s+/g, '-');
      // Clean previous room state so scanned room starts fresh or inherits from active peers
      setMessages([]);
      setWallpaperType('doodles');
      setCustomWallpaper(null);
      setWallpaperOpacity(18);
      setWallpaperBlur(false);
      setSyncedWallpaper(null);
      syncedWallpaperRef.current = null;
      if (typeof window !== 'undefined') {
        try {
          localStorage.removeItem('intekchat_wallpaper_custom');
          localStorage.removeItem('intekchat_wallpaper_type');
          localStorage.removeItem('intekchat_wallpaper_opacity');
          localStorage.removeItem('intekchat_wallpaper_blur');
        } catch {}
      }

      if (cleanRoom && cleanRoom === roomName) {
        const storageKey = getRoomStorageKey(cleanRoom);
        let list = [];
        try {
          const saved = localStorage.getItem(storageKey);
          if (saved) {
            const parsed = JSON.parse(saved);
            if (Array.isArray(parsed)) list = parsed;
          }
        } catch {}
        const now = Date.now();
        const rejoinMsg = {
          id: `sys-self-join-${now}-${Math.random().toString(36).substring(2, 6)}`,
          system: true,
          action: 'join',
          timestamp: now,
          text: `⚡ You rejoined room #${cleanRoom}`,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        };
        setMessages([...list, rejoinMsg]);
      } else {
        setMessages([]);
        setRoomName(cleanRoom);
      }
      setRoomPassword(pwd || '');
      setIsRoomProtected(!!pwd);
      setTotalParticipants(1);
      setActiveTab('chat');
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('room', cleanRoom);
        url.searchParams.set('tab', 'chat');
        if (pwd) url.searchParams.set('pwd', pwd);
        else url.searchParams.delete('pwd');
        url.searchParams.delete('pair');
        window.history.pushState({}, '', url.toString());
      }
      sounds.playJoin();
    }
  };

  // Handle Editing Room Details (Rename, Add Password, Change Password, or Remove Password, Auto-Delete Lifetime)
  const handleEditRoom = async ({ oldRoom, newRoom, currentPassword, newPassword, isRemovingPassword, autoDeleteMinutes }) => {
    if (!socketRef.current) throw new Error('Not connected to signaling server');

    const effectiveOldPass = currentPassword || roomPassword || null;
    let oldPasswordHash = null;
    if (effectiveOldPass) {
      oldPasswordHash = await hashPassword(effectiveOldPass);
    }

    const isProtected = Boolean(!isRemovingPassword && (newPassword || (isRoomProtected && !isRemovingPassword)));
    let newPasswordHash = null;
    if (newPassword && !isRemovingPassword) {
      newPasswordHash = await hashPassword(newPassword);
    } else if (isProtected && effectiveOldPass) {
      newPasswordHash = oldPasswordHash;
    }

    return new Promise((resolve) => {
      socketRef.current.emit(
        'edit-room',
        {
          oldRoom,
          newRoom,
          oldPasswordHash,
          newPasswordHash,
          isProtected,
          autoDeleteMinutes
        },
        (res) => {
          if (res && res.success) {
            const cleanNew = res.newRoom;
            setRoomName(cleanNew);
            setIsRoomProtected(res.isProtected);
            if (typeof res.autoDeleteExpiresAt !== 'undefined') {
              setAutoDeleteExpiresAt(res.autoDeleteExpiresAt);
              if (typeof window !== 'undefined' && cleanNew) {
                if (res.autoDeleteExpiresAt) {
                  localStorage.setItem(`intekchat_room_expires_${cleanNew}`, String(res.autoDeleteExpiresAt));
                } else {
                  localStorage.removeItem(`intekchat_room_expires_${cleanNew}`);
                }
              }
            }
            if (isRemovingPassword) {
              setRoomPassword('');
            } else if (newPassword) {
              setRoomPassword(newPassword);
            }

            if (typeof window !== 'undefined') {
              const url = new URL(window.location.href);
              url.searchParams.set('room', cleanNew);
              window.history.pushState({}, '', url.toString());
            }

            setMessages((prev) => [
              ...prev,
              {
                id: `sys-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
                system: true,
                text: `Room details updated to #${cleanNew} (${res.isProtected ? 'Password Protected 🔒' : 'Open Room 🔓'}${res.autoDeleteExpiresAt ? ' • Auto-Delete Active ⏱' : ''})`,
                time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
              }
            ]);
            sounds.playSuccess();
            resolve({ success: true, newRoom: cleanNew });
          } else {
            resolve({ success: false, error: res?.error || 'Failed to update room.' });
          }
        }
      );
    });
  };

  const handleLeaveRoom = () => {
    // 1. Wipe chat messages for this room from local storage and memory
    if (typeof window !== 'undefined' && roomName) {
      try {
        localStorage.removeItem(getRoomStorageKey(roomName));
        localStorage.removeItem(`intekchat_room_expires_${roomName}`);
      } catch {}
    }
    setMessages([]);
    setAutoDeleteExpiresAt(null);

    // 2. Wipe wallpaper completely and reset to clean defaults
    setWallpaperType('doodles');
    setCustomWallpaper(null);
    setWallpaperOpacity(18);
    setWallpaperBlur(false);
    setSyncedWallpaper(null);
    syncedWallpaperRef.current = null;
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('intekchat_wallpaper_custom');
        localStorage.removeItem('intekchat_wallpaper_type');
        localStorage.removeItem('intekchat_wallpaper_opacity');
        localStorage.removeItem('intekchat_wallpaper_blur');
      } catch {}
    }

    // 3. Reset theme to default sapphire
    setCurrentTheme('sapphire');
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('intekchat_theme', 'sapphire');
        document.documentElement.setAttribute('data-theme', 'sapphire');
      } catch {}
    }

    // 4. Reset room metadata
    setRoomName('');
    setRoomPassword('');
    setIsRoomProtected(false);
    setTotalParticipants(1);
    setPeers([]);

    // 5. Clean URL query parameters
    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('room');
        url.searchParams.delete('pwd');
        window.history.pushState({}, '', url.toString());
      } catch {}
    }

    // 6. Notify signaling server and clean up WebRTC
    try {
      socketRef.current?.emit('leave-room');
    } catch {}
    try {
      webrtcRef.current?.destroy();
    } catch {}

    // 7. Reset active file transfers and typing indicators
    setActiveTransfers({});
    setTypingUsers([]);

    sounds.playLeave();
  };

  const handleDeleteRoom = async (targetRoom, password) => {
    const cleanRoom = (targetRoom || roomName || '').trim().toLowerCase();
    if (!cleanRoom) return { success: false, error: 'No active room specified to delete' };

    let pHash = null;
    const effectivePass = password || roomPassword || null;
    if (effectivePass) {
      pHash = await hashPassword(effectivePass);
    }

    return new Promise((resolve) => {
      if (!socketRef.current) {
        resolve({ success: false, error: 'Signaling connection is closed' });
        return;
      }

      // If Socket.IO
      if (typeof socketRef.current.emit === 'function' && !socketRef.current.client) {
        socketRef.current.emit('delete-room', { room: cleanRoom, passwordHash: pHash }, (res) => {
          if (res && res.success) {
            sounds.playBurn();
            if (typeof window !== 'undefined') {
              try {
                localStorage.removeItem(getRoomStorageKey(cleanRoom));
                localStorage.removeItem(`intekchat_room_expires_${cleanRoom}`);
                localStorage.removeItem('intekchat_wallpaper_custom');
                localStorage.removeItem('intekchat_wallpaper_type');
                localStorage.removeItem('intekchat_wallpaper_opacity');
                localStorage.removeItem('intekchat_wallpaper_blur');
                const url = new URL(window.location.href);
                url.searchParams.delete('room');
                url.searchParams.delete('pwd');
                window.history.pushState({}, '', url.toString());
              } catch {}
            }
            setAutoDeleteExpiresAt(null);
            setMessages([]);
            setRoomName('');
            setRoomPassword('');
            setIsRoomProtected(false);
            setTotalParticipants(1);
            setIsRoomModalOpen(false);
            resolve({ success: true, room: cleanRoom });
          } else {
            resolve({ success: false, error: res?.error || 'Failed to delete room.' });
          }
        });
      } else {
        // Cloud signaling adapter fallback
        socketRef.current.emit('delete-room', { room: cleanRoom });
        sounds.playBurn();
        if (typeof window !== 'undefined') {
          try {
            localStorage.removeItem(getRoomStorageKey(cleanRoom));
            localStorage.removeItem(`intekchat_room_expires_${cleanRoom}`);
            localStorage.removeItem('intekchat_wallpaper_custom');
            localStorage.removeItem('intekchat_wallpaper_type');
            localStorage.removeItem('intekchat_wallpaper_opacity');
            localStorage.removeItem('intekchat_wallpaper_blur');
            const url = new URL(window.location.href);
            url.searchParams.delete('room');
            url.searchParams.delete('pwd');
            window.history.pushState({}, '', url.toString());
          } catch {}
        }
        setAutoDeleteExpiresAt(null);
        setMessages([]);
        setRoomName('');
        setRoomPassword('');
        setIsRoomProtected(false);
        setTotalParticipants(1);
        setIsRoomModalOpen(false);
        resolve({ success: true, room: cleanRoom });
      }
    });
  };

  // Room Auto-Delete (Self-Destruct) Countdown Watcher
  useEffect(() => {
    if (!roomName || !autoDeleteExpiresAt) return;

    const checkAutoDelete = () => {
      const now = Date.now();
      if (now >= autoDeleteExpiresAt) {
        const expiringRoom = roomName;
        handleDeleteRoom(expiringRoom, roomPassword);
        alert(`⏱ Room #${expiringRoom} was automatically deleted because its auto-delete lifetime expired.`);
      }
    };

    checkAutoDelete();
    const timer = setInterval(checkAutoDelete, 1000);
    return () => clearInterval(timer);
  }, [roomName, autoDeleteExpiresAt, roomPassword]);

  const handlePasswordPromptSubmit = (enteredPassword) => {
    setPasswordPromptError('');
    setIsPasswordPromptOpen(false);
    setRoomPassword(enteredPassword);
    if (pendingRoom && pendingRoom !== roomName) {
      setRoomName(pendingRoom);
    }
  };

  const handlePasswordPromptCancel = () => {
    setIsPasswordPromptOpen(false);
    setPasswordPromptError('');
    setPendingRoom('');
    handleLeaveRoom();
  };

  // Encrypted Relay File Transfer Fallback (Direct P2P DataChannel Bypass)
  const sendFileViaRelay = async (peerId, file, onProgress, transferId, batchMeta = null) => {
    if (!socketRef.current) throw new Error('Signaling connection is closed');

    const RELAY_CHUNK_SIZE = 32 * 1024; // 32KB chunking for optimal throughput & broker stability
    const totalChunks = Math.max(1, Math.ceil(file.size / RELAY_CHUNK_SIZE));

    // Fast binary to base64 converter: avoids slow single-char string loops that choke the event loop
    const toBase64Fast = (bytes) => {
      let binary = '';
      const len = bytes.byteLength;
      const subChunk = 0x4000; // 16KB sub-slices for apply() safety
      for (let i = 0; i < len; i += subChunk) {
        const sub = bytes.subarray(i, Math.min(i + subChunk, len));
        binary += String.fromCharCode.apply(null, sub);
      }
      return btoa(binary);
    };

    // 1. Send file metadata header via encrypted relay
    socketRef.current.emit('e2ee-relay', {
      to: peerId,
      type: 'file-relay-start',
      payload: {
        id: transferId,
        batchId: batchMeta?.batchId || null,
        fileIndex: typeof batchMeta?.fileIndex === 'number' ? batchMeta.fileIndex : 0,
        totalFiles: typeof batchMeta?.totalFiles === 'number' ? batchMeta.totalFiles : 1,
        name: file.name,
        size: file.size,
        mimeType: file.type,
        totalChunks,
        senderName: userProfile?.name || 'Peer'
      }
    });

    sounds.playTransferStart();

    // 2. Stream binary slices with non-blocking steady pacing
    let offset = 0;
    let sentBytes = 0;
    let lastTime = Date.now();
    let lastBytes = 0;

    for (let index = 0; index < totalChunks; index++) {
      if (cancelTokensRef.current.has(transferId) || (batchMeta?.batchId && cancelTokensRef.current.has(batchMeta.batchId))) {
        try {
          socketRef.current.emit('e2ee-relay', {
            to: peerId,
            type: 'file-cancel',
            payload: { id: transferId }
          });
        } catch {}
        throw new Error('Transfer cancelled by user');
      }

      if (offset >= file.size) break;

      const slice = file.slice(offset, offset + RELAY_CHUNK_SIZE);
      const buffer = await slice.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const base64Chunk = toBase64Fast(bytes);

      socketRef.current.emit('e2ee-relay', {
        to: peerId,
        type: 'file-relay-chunk',
        payload: {
          id: transferId,
          index,
          totalChunks,
          chunk: base64Chunk
        }
      });

      offset += bytes.byteLength;
      sentBytes += bytes.byteLength;

      const now = Date.now();
      if (now - lastTime > 120 || sentBytes >= file.size) {
        const timeDelta = (now - lastTime) / 1000;
        const bytesDelta = sentBytes - lastBytes;
        const speed = timeDelta > 0 ? bytesDelta / timeDelta : 0;
        lastTime = now;
        lastBytes = sentBytes;
        const progress = file.size > 0 ? Math.min(100, Math.round((sentBytes / file.size) * 100)) : 100;

        if (onProgress) {
          onProgress({ sentBytes, progress, speed });
        }
      }

      // Cooperative yield every 4 chunks to keep browser UI responsive
      if (index % 4 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }

      // 8ms pacing yield prevents socket buffer overflow while doubling relay speed
      await new Promise((r) => setTimeout(r, 8));
    }

    // 3. Send transfer complete
    socketRef.current.emit('e2ee-relay', {
      to: peerId,
      type: 'file-relay-done',
      payload: { id: transferId }
    });

    sounds.playTransferComplete();
  };

  // Send File Batch in IntekDrop Tab (Hybrid: WebRTC P2P Direct + Automatic Encrypted Relay Fallback)
  const executeSendBatch = async (batch) => {
    if (!webrtcRef.current && !socketRef.current) return;
    const { batchId, peerId, peerName, files, totalSize } = batch;
    let batchCompletedBytes = 0;

    try {
      for (let i = 0; i < files.length; i++) {
        if (batch.cancelled || cancelTokensRef.current.has(batchId)) {
          break;
        }

        const file = files[i];
        const fileTransferId = `${batchId}-f${i}`;
        const batchMeta = {
          batchId,
          fileIndex: i,
          totalFiles: files.length
        };

        setActiveTransfers((prev) => {
          if (!prev[batchId]) return prev;
          return {
            ...prev,
            [batchId]: {
              ...prev[batchId],
              status: 'transferring',
              fileName: file.name,
              currentFileIndex: i,
              totalFiles: files.length,
              totalBytes: totalSize,
              sentBytes: batchCompletedBytes
            }
          };
        });

        const handleFileProgress = (progressData) => {
          const totalSent = batchCompletedBytes + (progressData.sentBytes || 0);
          const overallProgress = totalSize > 0
            ? Math.min(100, Math.round((totalSent / totalSize) * 100))
            : 100;
          setActiveTransfers((prev) => {
            if (!prev[batchId]) return prev;
            return {
              ...prev,
              [batchId]: {
                ...prev[batchId],
                status: 'transferring',
                fileName: file.name,
                currentFileIndex: i,
                sentBytes: totalSent,
                totalBytes: totalSize,
                progress: overallProgress,
                speed: progressData.speed || 0
              }
            };
          });
        };

        try {
          await webrtcRef.current.sendFile(
            peerId,
            file,
            handleFileProgress,
            (id) => cancelTokensRef.current.has(id) || cancelTokensRef.current.has(batchId) || batch.cancelled,
            fileTransferId,
            batchMeta
          );
        } catch (webrtcErr) {
          if (batch.cancelled || cancelTokensRef.current.has(batchId)) break;
          console.warn('Direct WebRTC transfer unavailable, falling back to encrypted cloud relay...', webrtcErr);
          await sendFileViaRelay(
            peerId,
            file,
            handleFileProgress,
            fileTransferId,
            batchMeta
          );
        }

        batchCompletedBytes += file.size;
      }

      setTimeout(() => {
        setActiveTransfers((prev) => {
          const next = { ...prev };
          delete next[batchId];
          return next;
        });
        outgoingBatchesRef.current.delete(batchId);
      }, 1500);
    } catch (err) {
      console.error('Batch send failed:', err);
      if (!batch.cancelled && !cancelTokensRef.current.has(batchId)) {
        alert(`Could not send file to ${peerName || 'peer'}: ${err.message}`);
      }
      setActiveTransfers((prev) => {
        const next = { ...prev };
        delete next[batchId];
        return next;
      });
      outgoingBatchesRef.current.delete(batchId);
    }
  };

  const processSendQueue = async () => {
    if (isSendingFileRef.current || sendQueueRef.current.length === 0) return;
    isSendingFileRef.current = true;
    const batch = sendQueueRef.current.shift();
    if (batch) {
      try {
        await executeSendBatch(batch);
      } catch (e) {
        console.error('File send batch error:', e);
      } finally {
        isSendingFileRef.current = false;
      }
    } else {
      isSendingFileRef.current = false;
    }
    if (sendQueueRef.current.length > 0) {
      setTimeout(processSendQueue, 50);
    }
  };

  useEffect(() => {
    processSendQueueRef.current = processSendQueue;
  });

  const handleSendFile = (peerId, filesOrFile) => {
    const files = Array.isArray(filesOrFile) ? filesOrFile : [filesOrFile];
    if (files.length === 0 || !socketRef.current) return;

    const batchId = `batch-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const targetPeer = peersRef.current.find((p) => p.id === peerId);
    const peerName = targetPeer?.name || 'Peer';
    const filesMeta = files.map((f, idx) => ({
      index: idx,
      name: f.name,
      size: f.size,
      mimeType: f.type || 'application/octet-stream'
    }));
    const totalSize = files.reduce((sum, f) => sum + (f.size || 0), 0);

    const batch = {
      batchId,
      peerId,
      peerName,
      files,
      filesMeta,
      totalSize,
      cancelled: false
    };
    outgoingBatchesRef.current.set(batchId, batch);

    setActiveTransfers((prev) => ({
      ...prev,
      [batchId]: {
        id: batchId,
        peerId,
        peerName,
        direction: 'send',
        status: 'waiting-accept',
        fileName: files[0].name,
        currentFileIndex: 0,
        totalFiles: files.length,
        totalBytes: totalSize,
        sentBytes: 0,
        progress: 0,
        speed: 0
      }
    }));

    // Pre-warm WebRTC DataChannel in background while waiting for receiver to click Accept
    webrtcRef.current?.ensureChannelReady(peerId, 8000).catch(() => {});

    // Send transfer request prompt to receiver
    socketRef.current.emit('e2ee-relay', {
      to: peerId,
      type: 'transfer-request',
      payload: {
        batchId,
        senderId: userProfile?.id || socketRef.current?.id,
        senderName: userProfile?.name || 'Peer',
        senderDeviceType: userProfile?.deviceType || 'desktop',
        senderOs: userProfile?.os || '',
        files: filesMeta,
        totalFiles: filesMeta.length,
        totalSize
      }
    });
  };

  const handleAcceptTransferRequest = (request) => {
    setIncomingTransferRequests((prev) => prev.filter((r) => r.batchId !== request.batchId));
    acceptedIncomingBatchesRef.current.set(request.batchId, {
      ...request,
      completedFiles: [],
      completedBytes: 0
    });

    setActiveTransfers((prev) => ({
      ...prev,
      [request.batchId]: {
        id: request.batchId,
        direction: 'receive',
        status: 'connecting',
        fileName: request.files?.[0]?.name || 'Incoming files',
        currentFileIndex: 0,
        totalFiles: request.totalFiles || request.files?.length || 1,
        totalBytes: request.totalSize || 0,
        receivedBytes: 0,
        progress: 0,
        speed: 0,
        senderId: request.senderId
      }
    }));

    socketRef.current?.emit('e2ee-relay', {
      to: request.senderId,
      type: 'transfer-response',
      payload: {
        batchId: request.batchId,
        accepted: true
      }
    });
  };

  const handleDeclineTransferRequest = (request) => {
    setIncomingTransferRequests((prev) => prev.filter((r) => r.batchId !== request.batchId));
    socketRef.current?.emit('e2ee-relay', {
      to: request.senderId,
      type: 'transfer-response',
      payload: {
        batchId: request.batchId,
        accepted: false
      }
    });
  };

  const handleCancelTransfer = (transferId) => {
    cancelTokensRef.current.add(transferId);
    const outgoingBatch = outgoingBatchesRef.current.get(transferId);
    if (outgoingBatch) {
      outgoingBatch.cancelled = true;
      outgoingBatchesRef.current.delete(transferId);
      try {
        socketRef.current?.emit('e2ee-relay', {
          to: outgoingBatch.peerId,
          type: 'transfer-cancel-request',
          payload: { batchId: transferId }
        });
      } catch {}
    }
    acceptedIncomingBatchesRef.current.delete(transferId);
    setActiveTransfers((prev) => {
      const next = { ...prev };
      delete next[transferId];
      return next;
    });
  };

  // Send Chat Message (E2EE)
  const handleSendMessage = async (msgData) => {
    const messageId = `msg-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date();
    const time = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const fullMessage = {
      ...msgData,
      id: messageId,
      senderId: userProfile?.id || socketRef.current?.id,
      senderName: userProfile?.name || 'Anonymous',
      senderColor: userProfile?.colorIndex || 0,
      time,
      isBurned: false,
      seen: false,
      seenBy: []
    };

    // 1. Add plaintext directly to sender's view (deduplicated)
    setMessages((prev) => {
      if (prev.some((m) => m.id === messageId)) return prev;
      return [...prev, fullMessage];
    });

    // 2. Encrypt with AES-256-GCM before transmitting
    const encrypted = await encryptPayload(fullMessage, cryptoKeyRef.current);

    // 3. Send over WebRTC DataChannels first to all connected peers
    let sentPeerIds = [];
    if (webrtcRef.current) {
      sentPeerIds = webrtcRef.current.broadcastChatMessage(encrypted) || [];
    }

    // 4. Fallback encrypted zero-knowledge relay:
    // If ANY peer in the room was not reached via direct WebRTC DataChannel (e.g. 3 devices
    // connected, but WebRTC channel established only to 1 peer or pending on mobile carrier NAT),
    // broadcast via relay so ALL devices in the room receive the message!
    if (socketRef.current) {
      const activePeers = peers || [];
      const reachedCount = Array.isArray(sentPeerIds) ? sentPeerIds.length : 0;
      if (reachedCount < activePeers.length || activePeers.length === 0) {
        socketRef.current.emit('e2ee-relay', {
          payload: encrypted,
          type: 'chat'
        });
      }
    }
  };

  // Clear Chat (Dual Memory Wipe)
  const handleClearChat = () => {
    setMessages([]);
    sounds.playBurn();
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(getRoomStorageKey(roomName));
      } catch {}
    }

    let sentPeerIds = [];
    if (webrtcRef.current) {
      sentPeerIds = webrtcRef.current.broadcastClearChat() || [];
    }
    if (socketRef.current) {
      const activePeers = peers || [];
      const reachedCount = Array.isArray(sentPeerIds) ? sentPeerIds.length : 0;
      if (reachedCount < activePeers.length || activePeers.length === 0) {
        socketRef.current.emit('e2ee-relay', {
          type: 'clear'
        });
      }
    }
  };

  // Burn View-Once Image
  const handleBurnViewOnce = (messageId, senderId) => {
    setMessages((prev) => {
      const next = prev.map((m) => (m.id === messageId ? { ...m, isBurned: true, dataUrl: '' } : m));
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(getRoomStorageKey(roomName), JSON.stringify(next.slice(-250)));
        } catch {}
      }
      return next;
    });

    let sentDirect = false;
    if (webrtcRef.current) {
      sentDirect = webrtcRef.current.sendViewOnceBurned(senderId, messageId);
    }
    if (!sentDirect && socketRef.current) {
      socketRef.current.emit('e2ee-relay', {
        to: senderId,
        type: 'view-once-burned',
        payload: { messageId }
      });
    }
  };

  // Typing state broadcaster
  const handleTypingChange = useCallback((isTyping) => {
    if (!userProfile) return;
    const senderName = userProfile?.name || 'Anonymous';
    webrtcRef.current?.broadcastTyping(isTyping, senderName);
    if (socketRef.current) {
      socketRef.current.emit('e2ee-relay', {
        type: 'typing',
        payload: { isTyping, senderId: userProfile?.id, senderName }
      });
    }
  }, [userProfile]);

  // Mark unseen messages as seen and broadcast receipt
  const handleMarkMessagesSeen = useCallback((unseenMessageIds) => {
    if (!Array.isArray(unseenMessageIds) || unseenMessageIds.length === 0 || !userProfile) return;
    const receipt = {
      messageIds: unseenMessageIds,
      readerId: userProfile?.id,
      readerName: userProfile?.name || 'Peer'
    };
    webrtcRef.current?.broadcastMessageSeen(receipt);
    if (socketRef.current) {
      socketRef.current.emit('e2ee-relay', {
        type: 'message-seen',
        payload: receipt
      });
    }
  }, [userProfile]);

  // Broadcast room wallpaper to all participants
  const handleBroadcastWallpaper = useCallback(async (wallpaperSettings) => {
    if (!userProfile) return;

    let finalCustomImage = wallpaperSettings.customImage;
    if (wallpaperSettings.wallpaperType === 'custom' && finalCustomImage && finalCustomImage.length > 70000) {
      try {
        finalCustomImage = await compressWallpaperImage(finalCustomImage, 900, 0.70);
      } catch (e) {}
    }

    const payload = {
      ...wallpaperSettings,
      customImage: wallpaperSettings.wallpaperType === 'custom' ? finalCustomImage : null,
      senderId: userProfile?.id,
      senderName: userProfile?.name || 'Anonymous',
      timestamp: Date.now()
    };
    setSyncedWallpaper(payload);

    const wallTitle = wallpaperSettings.wallpaperType === 'custom'
      ? 'Custom Photo'
      : (wallpaperSettings.wallpaperType === 'none' ? 'Clean Solid' : wallpaperSettings.wallpaperType || 'Preset');

    setMessages((mPrev) => [
      ...mPrev,
      {
        id: `sys-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        system: true,
        text: `🎨 You set wallpaper: "${wallTitle}"`,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }
    ]);

    // 1. Send over direct WebRTC DataChannels to all connected peers
    if (webrtcRef.current) {
      try {
        webrtcRef.current.broadcastRoomWallpaper(payload);
      } catch (e) {
        console.warn('WebRTC wallpaper broadcast warning:', e);
      }
    }
    // 2. ALWAYS also emit through signaling relay to guarantee 100% room delivery
    if (socketRef.current) {
      try {
        socketRef.current.emit('e2ee-relay', {
          type: 'room-wallpaper',
          payload
        });
      } catch (e) {
        console.warn('Signaling wallpaper relay warning:', e);
      }
    }
  }, [userProfile]);

  const handleDeleteMessage = useCallback((messageId) => {
    setMessages((prev) => prev.filter((m) => m.id !== messageId));
    sounds.playClick();
  }, []);

  const handleToggleSound = () => {
    const muted = sounds.toggleMute();
    setSoundMuted(muted);
    if (!muted) sounds.playClick();
  };

  return (
    <div className="app-shell">
      {/* Top Cyber Navigation Bar */}
      <Navbar
        activeTab={activeTab}
        setActiveTab={handleSwitchTab}
        roomName={roomName}
        peerCount={peers.length}
        totalParticipants={totalParticipants}
        userProfile={userProfile}
        onOpenProfile={() => setIsProfileModalOpen(true)}
        onOpenQr={(mode = 'show') => {
          setQrModalMode(mode);
          setIsQrModalOpen(true);
        }}
        soundMuted={soundMuted}
        onToggleSound={handleToggleSound}
        currentTheme={currentTheme}
        onSelectTheme={handleSelectTheme}
        onOpenAppearance={handleOpenAppearance}
        isRoomProtected={isRoomProtected}
        onOpenRoomModal={() => handleOpenRoomModal()}
        autoDeleteExpiresAt={autoDeleteExpiresAt}
        onOpenAbout={() => setIsAboutModalOpen(true)}
        isStealthTextMode={isStealthTextMode}
        onToggleStealthText={() => setIsStealthTextMode((prev) => !prev)}
        onOpenRoomDetails={() => setIsRoomSidebarOpen((prev) => !prev)}
        onClearChat={handleClearChat}
        onLeaveRoom={handleLeaveRoom}
      />

      {/* Main View Area */}
      <main className="main-content">
        {activeTab === 'drop' ? (
          <RadarView
            peers={peers}
            userProfile={userProfile}
            onSendFile={handleSendFile}
            activeTransfers={activeTransfers}
            onCancelTransfer={handleCancelTransfer}
            onOpenQr={(mode = 'show') => {
              setQrModalMode(mode);
              setIsQrModalOpen(true);
            }}
            roomName={roomName}
            dropPairId={dropPairId || ''}
            onOpenAbout={() => setIsAboutModalOpen(true)}
          />
        ) : (
          <ChatView
            messages={messages}
            onSendMessage={handleSendMessage}
            onClearChat={handleClearChat}
            onDeleteMessage={handleDeleteMessage}
            onBurnViewOnce={handleBurnViewOnce}
            roomName={roomName}
            roomPassword={roomPassword}
            peers={peers}
            peerCount={peers.length}
            totalParticipants={totalParticipants}
            userProfile={userProfile}
            onJoinRoom={handleCreateOrJoinRoom}
            isRoomProtected={isRoomProtected}
            onOpenRoomModal={() => handleOpenRoomModal()}
            onOpenEditRoom={handleOpenEditRoom}
            onOpenProfile={() => setIsProfileModalOpen(true)}
            onOpenQr={(mode = 'show') => {
              setQrModalMode(mode);
              setIsQrModalOpen(true);
            }}
            onLeaveRoom={handleLeaveRoom}
            onDeleteRoom={handleDeleteRoom}
            typingUsers={typingUsers}
            onTypingChange={handleTypingChange}
            syncedWallpaper={syncedWallpaper}
            onBroadcastWallpaper={handleBroadcastWallpaper}
            onMarkMessagesSeen={handleMarkMessagesSeen}
            wallpaperType={wallpaperType}
            customWallpaper={customWallpaper}
            wallpaperOpacity={wallpaperOpacity}
            wallpaperBlur={wallpaperBlur}
            onOpenAppearance={handleOpenAppearance}
            onSelectWallpaper={handleSelectWallpaper}
            onUploadCustomWallpaper={handleUploadCustomWallpaper}
            onClearCustomWallpaper={handleClearCustomWallpaper}
            onChangeWallpaperOpacity={handleChangeWallpaperOpacity}
            onToggleWallpaperBlur={handleToggleWallpaperBlur}
            autoDeleteExpiresAt={autoDeleteExpiresAt}
            isStealthTextMode={isStealthTextMode}
            onSetStealthTextMode={setIsStealthTextMode}
            isSidebarOpen={isRoomSidebarOpen}
            onSetSidebarOpen={setIsRoomSidebarOpen}
          />
        )}
      </main>

      {/* Sleek Single-Line Creator Footer (always visible on IntekDrop; desktop-only on IntekChat) */}
      <footer className={`app-credit-footer ${activeTab === 'drop' ? 'credit-footer-drop' : 'credit-footer-chat'}`}>
        <span className="credit-line credit-line-left" aria-hidden="true" />
        <span className="credit-text">
          Designed &amp; Developed by{' '}
          <a
            href="https://intekhab-ansari.vercel.app/"
            target="_blank"
            rel="noopener noreferrer"
            className="credit-author-link"
          >
            Intekhab Ansari
          </a>
        </span>
        <span className="credit-line credit-line-right" aria-hidden="true" />
      </footer>

      {/* Profile Customization Modal */}
      <ProfileModal
        isOpen={isProfileModalOpen}
        onClose={() => setIsProfileModalOpen(false)}
        userProfile={userProfile}
        onUpdateProfile={handleUpdateProfile}
      />

      {/* QR Code / Share Room Modal & Camera Scanner */}
      <QrModal
        isOpen={isQrModalOpen}
        onClose={() => setIsQrModalOpen(false)}
        roomName={roomName}
        roomPassword={roomPassword}
        isRoomProtected={isRoomProtected}
        activeTab={activeTab}
        dropPairId={dropPairId || userProfile?.id || ''}
        userProfile={userProfile}
        peers={peers}
        initialMode={qrModalMode}
        onJoinScannedRoom={handleJoinScannedRoom}
      />

      {/* Incoming File Transfer Accept / Decline Modal */}
      <IncomingTransferModal
        request={incomingTransferRequests[0] || null}
        onAccept={handleAcceptTransferRequest}
        onDecline={handleDeclineTransferRequest}
      />

      {/* File Received Notification & Download Modal */}
      <FileReceiveModal
        fileData={receivedFileModal}
        onClose={() => setReceivedFileModal(null)}
      />

      {/* Room Manager Modal (Create Unique Room, Password Protection, Join, Edit & Leave) */}
      <RoomModal
        isOpen={isRoomModalOpen}
        onClose={() => setIsRoomModalOpen(false)}
        currentRoom={roomName}
        roomPassword={roomPassword}
        isRoomProtected={isRoomProtected}
        onCreateRoom={handleCreateOrJoinRoom}
        onJoinRoom={handleCreateOrJoinRoom}
        onLeaveRoom={handleLeaveRoom}
        onDeleteRoom={handleDeleteRoom}
        onEditRoom={handleEditRoom}
        onOpenQr={(mode = 'show') => {
          setQrModalMode(mode);
          setIsQrModalOpen(true);
        }}
        initialTab={roomModalInitialTab}
        autoDeleteExpiresAt={autoDeleteExpiresAt}
      />

      {/* Password Prompt Modal for Unlocking Protected Rooms */}
      <PasswordPromptModal
        isOpen={isPasswordPromptOpen}
        roomName={pendingRoom || roomName}
        error={passwordPromptError}
        onSubmitPassword={handlePasswordPromptSubmit}
        onCancel={handlePasswordPromptCancel}
      />

      {/* Unified Appearance Modal (App Color Theme & Chat Wallpaper) */}
      <WallpaperModal
        isOpen={isAppearanceModalOpen}
        onClose={() => setIsAppearanceModalOpen(false)}
        initialTab={appearanceInitialTab}
        currentTheme={currentTheme}
        onSelectTheme={handleSelectTheme}
        currentWallpaper={wallpaperType}
        customImage={customWallpaper}
        opacity={wallpaperOpacity}
        blur={wallpaperBlur}
        isRoomActive={!!roomName}
        roomName={roomName}
        onSelectWallpaper={handleSelectWallpaper}
        onUploadCustom={handleUploadCustomWallpaper}
        onClearCustom={handleClearCustomWallpaper}
        onChangeOpacity={handleChangeWallpaperOpacity}
        onToggleBlur={handleToggleWallpaperBlur}
        onBroadcastWallpaper={handleBroadcastWallpaper}
      />

      {/* Crawlable About & FAQ Modal for Search Engine Rich Snippets & Users */}
      <AboutFaqModal
        isOpen={isAboutModalOpen}
        onClose={() => setIsAboutModalOpen(false)}
      />
    </div>
  );
}
