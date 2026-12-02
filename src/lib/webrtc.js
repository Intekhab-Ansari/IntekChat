// High-Speed WebRTC P2P DataChannel Engine with Adaptive Backpressure & Flow Control
import { sounds } from './sound';

const ICE_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    {
      urls: [
        'turn:openrelay.metered.ca:80',
        'turn:openrelay.metered.ca:443',
        'turn:openrelay.metered.ca:443?transport=tcp'
      ],
      username: 'openrelay',
      credential: 'openrelay'
    }
  ],
  iceCandidatePoolSize: 10
};

// 64 KB chunk size: 4x higher throughput while safely within modern WebRTC SCTP limits
const CHUNK_SIZE = 64 * 1024;
// Buffer thresholds calibrated for maximum gigabit LAN/Wi-Fi throughput with smooth flow control
const BUFFERED_AMOUNT_LOW_THRESHOLD = 256 * 1024; // 256 KB
const BUFFERED_AMOUNT_MAX = 1024 * 1024; // 1 MB queue window for pipelined high-speed streaming

export class WebRTCManager {
  constructor(socket, selfPeerInfo, callbacks = {}) {
    this.socket = socket;
    this.selfPeer = selfPeerInfo;
    this.callbacks = callbacks;
    // remoteSocketId -> RTCPeerConnection
    this.peers = new Map();
    // remoteSocketId -> RTCDataChannel
    this.channels = new Map();
    // fileTransferId -> { meta, chunks: [], receivedBytes: 0, startTime: number }
    this.incomingFiles = new Map();
    // remoteSocketId -> [RTCIceCandidateInit]
    this.pendingIceCandidates = new Map();

    this.setupSignaling();
  }

  updateSelfPeer(updated) {
    this.selfPeer = updated;
  }

  setupSignaling() {
    if (!this.socket) return;

    this.socket.on('signal-offer', async ({ from, offer, fromPeer }) => {
      await this.handleOffer(from, offer, fromPeer);
    });

    this.socket.on('signal-answer', async ({ from, answer }) => {
      await this.handleAnswer(from, answer);
    });

    this.socket.on('signal-ice-candidate', async ({ from, candidate }) => {
      await this.handleIceCandidate(from, candidate);
    });

    this.socket.on('peer-left', ({ id }) => {
      this.closePeer(id);
    });
  }

  getOrCreatePeer(remoteId) {
    if (this.peers.has(remoteId)) {
      const existingPc = this.peers.get(remoteId);
      if (existingPc.connectionState !== 'failed' && existingPc.connectionState !== 'closed') {
        return existingPc;
      }
      this.closePeer(remoteId);
    }

    const pc = new RTCPeerConnection(ICE_SERVERS);
    this.peers.set(remoteId, pc);

    pc.onicecandidate = (event) => {
      if (event.candidate && this.socket) {
        this.socket.emit('signal-ice-candidate', {
          to: remoteId,
          candidate: event.candidate
        });
      }
    };

    pc.ondatachannel = (event) => {
      this.setupChannel(remoteId, event.channel);
    };

    pc.onconnectionstatechange = () => {
      if (this.callbacks.onConnectionStateChange) {
        this.callbacks.onConnectionStateChange(remoteId, pc.connectionState);
      }
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this.closePeer(remoteId);
      }
    };

    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'failed') {
        this.closePeer(remoteId);
      }
    };

    return pc;
  }

  setupChannel(remoteId, channel) {
    channel.binaryType = 'arraybuffer';
    channel.bufferedAmountLowThreshold = BUFFERED_AMOUNT_LOW_THRESHOLD;
    this.channels.set(remoteId, channel);

    channel.onopen = () => {
      if (this.callbacks.onChannelOpen) {
        this.callbacks.onChannelOpen(remoteId);
      }
    };

    channel.onclose = () => {
      if (this.callbacks.onChannelClose) {
        this.callbacks.onChannelClose(remoteId);
      }
      this.channels.delete(remoteId);
    };

    channel.onmessage = (event) => {
      this.handleIncomingData(remoteId, event.data);
    };
  }

  // Connect to a remote peer (caller initiates offer)
  async connectToPeer(remoteId) {
    if (!remoteId || remoteId === this.selfPeer?.id) return;
    try {
      const pc = this.getOrCreatePeer(remoteId);

      // Guard: If channel already open or already negotiating, avoid collision offer
      const existingChannel = this.channels.get(remoteId);
      if (existingChannel && existingChannel.readyState === 'open') {
        return;
      }
      if (pc.signalingState !== 'stable') {
        return;
      }

      const channel = pc.createDataChannel('intek-channel', { ordered: true });
      this.setupChannel(remoteId, channel);

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      this.socket.emit('signal-offer', {
        to: remoteId,
        offer,
        fromPeer: this.selfPeer
      });
    } catch (err) {
      console.warn('Failed to create offer for peer:', remoteId, err);
    }
  }

  async handleOffer(from, offer, fromPeer) {
    try {
      const pc = this.getOrCreatePeer(from);

      // WebRTC Perfect Negotiation / Glare handling
      const myId = this.socket?.id || this.socket?.selfId || this.selfPeer?.id || '';
      const isPolite = myId > from;
      const isOfferCollision = pc.signalingState !== 'stable';

      if (isOfferCollision) {
        if (!isPolite) {
          // Impolite peer: ignore incoming collision offer, let our offer stand
          return;
        }
        // Polite peer: rollback local offer to accept incoming remote offer
        await pc.setLocalDescription({ type: 'rollback' });
      }

      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      await this.drainPendingIceCandidates(from);

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      this.socket.emit('signal-answer', {
        to: from,
        answer
      });
    } catch (err) {
      console.error('Failed to handle offer from:', from, err);
    }
  }

  async handleAnswer(from, answer) {
    try {
      const pc = this.peers.get(from);
      if (pc && pc.signalingState === 'have-local-offer') {
        await pc.setRemoteDescription(new RTCSessionDescription(answer));
        await this.drainPendingIceCandidates(from);
      }
    } catch (err) {
      console.error('Failed to handle answer from:', from, err);
    }
  }

  async handleIceCandidate(from, candidate) {
    try {
      const pc = this.getOrCreatePeer(from);
      if (pc.remoteDescription && pc.remoteDescription.type) {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } else {
        if (!this.pendingIceCandidates.has(from)) {
          this.pendingIceCandidates.set(from, []);
        }
        this.pendingIceCandidates.get(from).push(candidate);
      }
    } catch (err) {
      console.warn('Failed to add ICE candidate:', err);
    }
  }

  async drainPendingIceCandidates(peerId) {
    if (!this.pendingIceCandidates || !this.pendingIceCandidates.has(peerId)) return;
    const queued = this.pendingIceCandidates.get(peerId) || [];
    this.pendingIceCandidates.delete(peerId);
    const pc = this.peers.get(peerId);
    if (!pc) return;

    for (const cand of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch (err) {
        console.warn('Error applying queued ICE candidate:', err);
      }
    }
  }

  // Handle incoming data channel packets (JSON control or binary chunks)
  handleIncomingData(fromPeerId, data) {
    if (typeof data === 'string') {
      try {
        const message = JSON.parse(data);
        this.handleControlMessage(fromPeerId, message);
      } catch (err) {
        console.error('Failed to parse text message:', err);
      }
    } else if (data instanceof ArrayBuffer) {
      this.handleBinaryChunk(fromPeerId, data);
    } else if (data instanceof Blob) {
      // Safari / iOS WebKit occasionally delivers data channel packets as Blobs
      data.arrayBuffer().then((buf) => {
        this.handleBinaryChunk(fromPeerId, buf);
      }).catch((err) => {
        console.warn('Failed to parse incoming blob chunk:', err);
      });
    }
  }

  handleControlMessage(fromPeerId, msg) {
    switch (msg.type) {
      case 'file-meta': {
        // Clean up any previous stale/abandoned transfer from this peer to avoid chunk pollution
        for (const [existingId, record] of this.incomingFiles.entries()) {
          if (record.senderId === fromPeerId) {
            if (record.watchdog) clearTimeout(record.watchdog);
            this.incomingFiles.delete(existingId);
          }
        }

        const resetWatchdog = (id) => {
          const rec = this.incomingFiles.get(id);
          if (!rec) return;
          if (rec.watchdog) clearTimeout(rec.watchdog);
          rec.watchdog = setTimeout(() => {
            console.warn(`WebRTC transfer ${id} stalled (no chunks for 20s). Cleaning up...`);
            this.incomingFiles.delete(id);
            if (this.callbacks.onFileTransferCancel) {
              this.callbacks.onFileTransferCancel(id);
            }
          }, 20000);
        };

        // Incoming file header
        this.incomingFiles.set(msg.id, {
          id: msg.id,
          batchId: msg.batchId || null,
          fileIndex: typeof msg.fileIndex === 'number' ? msg.fileIndex : 0,
          totalFiles: typeof msg.totalFiles === 'number' ? msg.totalFiles : 1,
          name: msg.name,
          size: msg.size,
          mimeType: msg.mimeType,
          totalChunks: msg.totalChunks,
          senderId: fromPeerId,
          senderName: msg.senderName,
          chunks: [],
          receivedBytes: 0,
          startTime: Date.now(),
          lastTelemetryTime: Date.now(),
          lastTelemetryBytes: 0,
          watchdog: null
        });
        resetWatchdog(msg.id);

        sounds.playTransferStart();

        if (this.callbacks.onFileTransferStart) {
          this.callbacks.onFileTransferStart(msg);
        }
        break;
      }

      case 'file-done': {
        const fileRecord = this.incomingFiles.get(msg.id);
        if (fileRecord) {
          if (fileRecord.watchdog) clearTimeout(fileRecord.watchdog);
          const blob = new Blob(fileRecord.chunks, {
            type: fileRecord.mimeType || 'application/octet-stream'
          });
          // Immediate memory free to handle massive files smoothly
          fileRecord.chunks = [];
          const url = URL.createObjectURL(blob);

          sounds.playTransferComplete();

          if (this.callbacks.onFileTransferComplete) {
            this.callbacks.onFileTransferComplete({
              id: fileRecord.id,
              batchId: fileRecord.batchId,
              fileIndex: fileRecord.fileIndex,
              totalFiles: fileRecord.totalFiles,
              name: fileRecord.name,
              size: fileRecord.size,
              mimeType: fileRecord.mimeType,
              blob,
              url,
              senderId: fromPeerId,
              senderName: fileRecord.senderName
            });
          }

          this.incomingFiles.delete(msg.id);
        }
        break;
      }

      case 'file-cancel': {
        if (this.incomingFiles.has(msg.id)) {
          const rec = this.incomingFiles.get(msg.id);
          if (rec?.watchdog) clearTimeout(rec.watchdog);
          this.incomingFiles.delete(msg.id);
          if (this.callbacks.onFileTransferCancel) {
            this.callbacks.onFileTransferCancel(msg.id);
          }
        }
        break;
      }

      case 'chat-message': {
        if (this.callbacks.onChatMessage) {
          this.callbacks.onChatMessage(msg.payload, fromPeerId);
        }
        break;
      }

      case 'chat-clear': {
        if (this.callbacks.onChatClear) {
          this.callbacks.onChatClear(fromPeerId);
        }
        break;
      }

      case 'view-once-burned': {
        if (this.callbacks.onViewOnceBurned) {
          this.callbacks.onViewOnceBurned(msg.messageId);
        }
        break;
      }

      case 'chat-typing': {
        if (this.callbacks.onTyping) {
          this.callbacks.onTyping(msg);
        }
        break;
      }

      case 'message-seen': {
        if (this.callbacks.onMessageSeen) {
          this.callbacks.onMessageSeen(msg);
        }
        break;
      }

      case 'room-wallpaper': {
        if (this.callbacks.onRoomWallpaper) {
          this.callbacks.onRoomWallpaper(msg.payload, fromPeerId);
        }
        break;
      }

      case 'room-state-sync': {
        if (this.callbacks.onRoomStateSync) {
          this.callbacks.onRoomStateSync(msg.payload, fromPeerId);
        }
        break;
      }

      case 'request-room-sync': {
        if (this.callbacks.onRequestRoomSync) {
          this.callbacks.onRequestRoomSync(fromPeerId);
        }
        break;
      }

      default:
        break;
    }
  }

  handleBinaryChunk(fromPeerId, buffer) {
    // Determine active incoming transfer for this peer
    let activeRecord = null;
    for (const record of this.incomingFiles.values()) {
      if (record.senderId === fromPeerId) {
        activeRecord = record;
        break;
      }
    }

    if (!activeRecord) return;

    // Reset watchdog on each incoming binary chunk
    if (activeRecord.watchdog) {
      clearTimeout(activeRecord.watchdog);
    }
    activeRecord.watchdog = setTimeout(() => {
      console.warn(`WebRTC transfer ${activeRecord.id} stalled (no chunks for 20s). Cleaning up...`);
      this.incomingFiles.delete(activeRecord.id);
      if (this.callbacks.onFileTransferCancel) {
        this.callbacks.onFileTransferCancel(activeRecord.id);
      }
    }, 20000);

    activeRecord.chunks.push(buffer);
    activeRecord.receivedBytes += buffer.byteLength;

    const now = Date.now();
    // Fire progress updates at most every 150ms
    if (now - activeRecord.lastTelemetryTime > 150 || activeRecord.receivedBytes >= activeRecord.size) {
      const timeDelta = (now - activeRecord.lastTelemetryTime) / 1000;
      const bytesDelta = activeRecord.receivedBytes - activeRecord.lastTelemetryBytes;
      const speed = timeDelta > 0 ? bytesDelta / timeDelta : 0; // Bytes/sec

      activeRecord.lastTelemetryTime = now;
      activeRecord.lastTelemetryBytes = activeRecord.receivedBytes;

      const progress = activeRecord.size > 0
        ? Math.min(100, Math.round((activeRecord.receivedBytes / activeRecord.size) * 100))
        : 100;

      if (this.callbacks.onTransferProgress) {
        this.callbacks.onTransferProgress({
          id: activeRecord.id,
          batchId: activeRecord.batchId,
          fileIndex: activeRecord.fileIndex,
          totalFiles: activeRecord.totalFiles,
          direction: 'receive',
          receivedBytes: activeRecord.receivedBytes,
          totalBytes: activeRecord.size,
          progress,
          speed,
          fileName: activeRecord.name
        });
      }
    }
  }

  // Ensure data channel is ready before transfer, auto-initiating or recovering peer connection if needed
  async ensureChannelReady(remoteId, timeoutMs = 5000) {
    const existing = this.channels.get(remoteId);
    if (existing && existing.readyState === 'open') {
      return existing;
    }

    // If channel doesn't exist or is closed/closing, or peer connection is stale/stuck/failed, reset & re-initiate
    const existingPc = this.peers.get(remoteId);
    if (
      !existingPc ||
      existingPc.connectionState === 'failed' ||
      existingPc.connectionState === 'closed' ||
      existingPc.connectionState === 'disconnected' ||
      existingPc.iceConnectionState === 'failed' ||
      existingPc.signalingState !== 'stable'
    ) {
      this.closePeer(remoteId);
    }

    try {
      await this.connectToPeer(remoteId);
    } catch (err) {
      console.warn('Auto-initiate connectToPeer error:', err);
    }

    return new Promise((resolve, reject) => {
      const startTime = Date.now();
      let retriedFresh = false;
      const checkInterval = setInterval(() => {
        const ch = this.channels.get(remoteId);
        if (ch && ch.readyState === 'open') {
          clearInterval(checkInterval);
          resolve(ch);
          return;
        }

        const elapsed = Date.now() - startTime;
        // At halfway point, if still not connected and no open channel, force one clean renegotiation
        if (!retriedFresh && elapsed > timeoutMs * 0.5) {
          retriedFresh = true;
          const pc = this.peers.get(remoteId);
          if (!pc || pc.connectionState === 'failed' || pc.connectionState === 'disconnected' || pc.iceConnectionState === 'checking' || pc.signalingState !== 'stable') {
            this.closePeer(remoteId);
            this.connectToPeer(remoteId).catch(() => {});
          }
        }

        if (elapsed > timeoutMs) {
          clearInterval(checkInterval);
          reject(new Error('Peer connection data channel timed out'));
        }
      }, 50);
    });
  }

  // Ultra-Fast File Sending with Adaptive Backpressure & Buffer Monitoring
  async sendFile(remoteId, file, onProgress, onCancelCheck, customTransferId, batchMeta = null) {
    let channel = this.channels.get(remoteId);
    if (!channel || channel.readyState !== 'open') {
      channel = await this.ensureChannelReady(remoteId, 5000);
    }

    const pc = this.peers.get(remoteId);
    const maxSctpSize = pc?.sctp?.maxMessageSize || 65536;
    const effectiveChunkSize = Math.min(CHUNK_SIZE, Math.max(16 * 1024, maxSctpSize - 1024));

    const transferId = customTransferId || `file-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const totalChunks = Math.max(1, Math.ceil(file.size / effectiveChunkSize));

    // 1. Send file metadata header
    const meta = {
      type: 'file-meta',
      id: transferId,
      batchId: batchMeta?.batchId || null,
      fileIndex: typeof batchMeta?.fileIndex === 'number' ? batchMeta.fileIndex : 0,
      totalFiles: typeof batchMeta?.totalFiles === 'number' ? batchMeta.totalFiles : 1,
      name: file.name,
      size: file.size,
      mimeType: file.type,
      totalChunks,
      senderName: this.selfPeer?.name || 'Peer'
    };

    channel.send(JSON.stringify(meta));
    sounds.playTransferStart();

    // 2. Stream binary slices with non-blocking backpressure flow control
    let offset = 0;
    let sentBytes = 0;
    let lastTime = Date.now();
    let lastBytes = 0;

    const waitForBufferDrain = () => {
      return new Promise((resolve, reject) => {
        if (!channel || channel.readyState !== 'open') {
          return reject(new Error('DataChannel closed during transfer'));
        }
        if (channel.bufferedAmount <= BUFFERED_AMOUNT_LOW_THRESHOLD) {
          return resolve();
        }

        let pollInterval = null;
        let hardTimer = null;

        const cleanup = () => {
          channel.removeEventListener('bufferedamountlow', onDrain);
          channel.removeEventListener('close', onClose);
          channel.removeEventListener('error', onError);
          if (pollInterval) clearInterval(pollInterval);
          if (hardTimer) clearTimeout(hardTimer);
        };

        const onDrain = () => {
          cleanup();
          resolve();
        };

        const onClose = () => {
          cleanup();
          reject(new Error('DataChannel closed while waiting for buffer drain'));
        };

        const onError = (err) => {
          cleanup();
          reject(err || new Error('DataChannel error while waiting for buffer drain'));
        };

        channel.addEventListener('bufferedamountlow', onDrain);
        channel.addEventListener('close', onClose);
        channel.addEventListener('error', onError);

        // Fallback polling every 20ms in case the browser misses bufferedamountlow event
        pollInterval = setInterval(() => {
          if (channel.readyState !== 'open') {
            cleanup();
            reject(new Error('DataChannel closed'));
          } else if (channel.bufferedAmount <= BUFFERED_AMOUNT_LOW_THRESHOLD) {
            cleanup();
            resolve();
          }
        }, 20);

        // Safety timeout to guarantee it never hangs permanently
        hardTimer = setTimeout(() => {
          cleanup();
          if (channel.readyState === 'open') {
            resolve();
          } else {
            reject(new Error('Buffer drain timeout'));
          }
        }, 7000);
      });
    };

    let lastYieldTime = Date.now();
    while (offset < file.size) {
      if (onCancelCheck && onCancelCheck(transferId)) {
        try {
          channel.send(JSON.stringify({ type: 'file-cancel', id: transferId }));
        } catch {}
        return { cancelled: true };
      }

      if (channel.readyState !== 'open') {
        throw new Error('DataChannel disconnected during transfer');
      }

      // Check backpressure before reading slice into memory
      if (channel.bufferedAmount >= BUFFERED_AMOUNT_MAX) {
        await waitForBufferDrain();
      }

      const slice = file.slice(offset, offset + effectiveChunkSize);
      const buffer = await slice.arrayBuffer();

      // Retry send with backpressure drain if buffer is temporarily saturated
      let sent = false;
      let retries = 0;
      while (!sent && retries < 4) {
        try {
          channel.send(buffer);
          sent = true;
        } catch (sendErr) {
          retries++;
          if (retries >= 4) throw sendErr;
          await waitForBufferDrain();
          await new Promise((r) => setTimeout(r, 15));
        }
      }

      offset += buffer.byteLength;
      sentBytes += buffer.byteLength;

      const now = Date.now();
      // Yield only every ~16ms so UI stays 60fps without throttling wire/Wi-Fi speed
      if (now - lastYieldTime > 16) {
        lastYieldTime = now;
        await new Promise((r) => setTimeout(r, 0));
      }

      if (now - lastTime > 120 || sentBytes >= file.size) {
        const timeDelta = (now - lastTime) / 1000;
        const bytesDelta = sentBytes - lastBytes;
        const speed = timeDelta > 0 ? bytesDelta / timeDelta : 0;

        lastTime = now;
        lastBytes = sentBytes;

        const progress = file.size > 0
          ? Math.min(100, Math.round((sentBytes / file.size) * 100))
          : 100;

        if (onProgress) {
          onProgress({
            id: transferId,
            direction: 'send',
            sentBytes,
            totalBytes: file.size,
            progress,
            speed,
            fileName: file.name
          });
        }
      }
    }

    // Wait until buffered bytes drain below threshold before sending file-done
    if (channel.bufferedAmount > BUFFERED_AMOUNT_LOW_THRESHOLD) {
      await waitForBufferDrain();
    }

    // 3. Send completion packet
    channel.send(JSON.stringify({ type: 'file-done', id: transferId }));
    sounds.playTransferComplete();

    return { success: true, transferId };
  }

  // Send Direct Encrypted Chat Message or Control Packet
  sendChatMessage(remoteId, payload) {
    const channel = this.channels.get(remoteId);
    if (channel && channel.readyState === 'open') {
      channel.send(
        JSON.stringify({
          type: 'chat-message',
          payload
        })
      );
      return true;
    }
    return false;
  }

  // Broadcast to all open channels in room, returns array of reached peer IDs
  broadcastChatMessage(payload) {
    const sentPeerIds = [];
    const packet = JSON.stringify({
      type: 'chat-message',
      payload
    });

    for (const [peerId, channel] of this.channels.entries()) {
      if (channel && channel.readyState === 'open') {
        try {
          channel.send(packet);
          sentPeerIds.push(peerId);
        } catch (e) {
          console.warn('Failed to send on data channel to peer:', peerId, e);
        }
      }
    }
    return sentPeerIds;
  }

  // Broadcast Clear Chat command, returns array of reached peer IDs
  broadcastClearChat() {
    const sentPeerIds = [];
    const packet = JSON.stringify({ type: 'chat-clear' });

    for (const [peerId, channel] of this.channels.entries()) {
      if (channel && channel.readyState === 'open') {
        try {
          channel.send(packet);
          sentPeerIds.push(peerId);
        } catch (e) {}
      }
    }
    return sentPeerIds;
  }

  // Notify sender that a View Once image was burned
  sendViewOnceBurned(senderId, messageId) {
    const channel = this.channels.get(senderId);
    if (channel && channel.readyState === 'open') {
      try {
        channel.send(
          JSON.stringify({
            type: 'view-once-burned',
            messageId
          })
        );
        return true;
      } catch (e) {}
    }
    return false;
  }

  // Broadcast typing status to peers
  broadcastTyping(isTyping, senderName) {
    const packet = JSON.stringify({
      type: 'chat-typing',
      isTyping,
      senderId: this.selfPeer?.id,
      senderName: senderName || this.selfPeer?.name || 'Peer'
    });
    for (const channel of this.channels.values()) {
      if (channel && channel.readyState === 'open') {
        try {
          channel.send(packet);
        } catch (e) {}
      }
    }
  }

  // Broadcast message seen receipts
  broadcastMessageSeen(receipt) {
    const packet = JSON.stringify({
      type: 'message-seen',
      ...receipt
    });
    for (const channel of this.channels.values()) {
      if (channel && channel.readyState === 'open') {
        try {
          channel.send(packet);
        } catch (e) {}
      }
    }
  }

  // Broadcast room wallpaper sync
  broadcastRoomWallpaper(payload) {
    const sentPeerIds = [];
    const packet = JSON.stringify({
      type: 'room-wallpaper',
      payload
    });
    for (const [peerId, channel] of this.channels.entries()) {
      if (channel && channel.readyState === 'open') {
        try {
          channel.send(packet);
          sentPeerIds.push(peerId);
        } catch (e) {}
      }
    }
    return sentPeerIds;
  }

  // Send room wallpaper to a single newly connected peer
  sendRoomWallpaperToPeer(peerId, payload) {
    const channel = this.channels.get(peerId);
    if (channel && channel.readyState === 'open') {
      try {
        channel.send(JSON.stringify({
          type: 'room-wallpaper',
          payload
        }));
        return true;
      } catch (e) {}
    }
    return false;
  }

  // Send complete room state (messages, wallpaper, theme) to a newly joined peer
  sendRoomStateSyncToPeer(peerId, payload) {
    const channel = this.channels.get(peerId);
    if (channel && channel.readyState === 'open') {
      try {
        channel.send(JSON.stringify({
          type: 'room-state-sync',
          payload
        }));
        return true;
      } catch (e) {
        console.warn('Failed to send room-state-sync on data channel:', e);
      }
    }
    return false;
  }

  // Request room state sync from an existing peer in the room
  requestRoomSyncFromPeer(peerId) {
    const channel = this.channels.get(peerId);
    if (channel && channel.readyState === 'open') {
      try {
        channel.send(JSON.stringify({
          type: 'request-room-sync'
        }));
        return true;
      } catch (e) {}
    }
    return false;
  }


  closePeer(remoteId) {
    if (this.pendingIceCandidates) {
      this.pendingIceCandidates.delete(remoteId);
    }
    // Clean up any pending incoming file transfers for this peer
    for (const [id, rec] of this.incomingFiles.entries()) {
      if (rec.senderId === remoteId) {
        if (rec.watchdog) clearTimeout(rec.watchdog);
        this.incomingFiles.delete(id);
        if (this.callbacks.onFileTransferCancel) {
          this.callbacks.onFileTransferCancel(id);
        }
      }
    }
    if (this.channels.has(remoteId)) {
      try {
        this.channels.get(remoteId).close();
      } catch {}
      this.channels.delete(remoteId);
    }
    if (this.peers.has(remoteId)) {
      try {
        this.peers.get(remoteId).close();
      } catch {}
      this.peers.delete(remoteId);
    }
  }

  destroy() {
    for (const peerId of this.peers.keys()) {
      this.closePeer(peerId);
    }
    for (const rec of this.incomingFiles.values()) {
      if (rec?.watchdog) clearTimeout(rec.watchdog);
    }
    this.incomingFiles.clear();
  }
}
