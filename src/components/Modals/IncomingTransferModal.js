'use client';

import React from 'react';
import {
  Check,
  X,
  FileText,
  Image as ImageIcon,
  Film,
  Music,
  Archive,
  Laptop,
  Smartphone,
  Tablet,
  DownloadCloud,
  Files
} from 'lucide-react';
import { formatBytes } from '@/lib/peer';
import { sounds } from '@/lib/sound';

export default function IncomingTransferModal({ request, onAccept, onDecline }) {
  if (!request) return null;

  const files = request.files || [];
  const totalFiles = request.totalFiles || files.length || 1;
  const totalSize = request.totalSize ?? files.reduce((sum, f) => sum + (f.size || 0), 0);

  const getDeviceIcon = (deviceType) => {
    switch (deviceType) {
      case 'mobile':
        return <Smartphone size={20} className="text-cyan" />;
      case 'tablet':
        return <Tablet size={20} className="text-cyan" />;
      case 'desktop':
      default:
        return <Laptop size={20} className="text-cyan" />;
    }
  };

  const getFileIcon = (mimeType = '', name = '') => {
    const ext = name.split('.').pop()?.toLowerCase() || '';
    if (mimeType.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) {
      return <ImageIcon size={16} className="text-cyan" />;
    }
    if (mimeType.startsWith('video/') || ['mp4', 'mov', 'webm', 'mkv', 'avi'].includes(ext)) {
      return <Film size={16} className="text-purple" />;
    }
    if (mimeType.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'flac', 'm4a'].includes(ext)) {
      return <Music size={16} className="text-emerald" />;
    }
    if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) {
      return <Archive size={16} className="text-amber" />;
    }
    return <FileText size={16} className="text-cyan" />;
  };

  return (
    <div className="modal-backdrop incoming-transfer-backdrop">
      <div
        className="modal-card incoming-transfer-card"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="incoming-transfer-title"
      >
        <div className="modal-header">
          <div className="modal-title-group">
            <div className="incoming-device-badge">
              {getDeviceIcon(request.senderDeviceType)}
              <span className="incoming-pulse-ring" />
            </div>
            <div>
              <h3 id="incoming-transfer-title">Incoming File Transfer</h3>
              <p>
                <strong>{request.senderName || 'Nearby Device'}</strong>
                {request.senderOs ? ` (${request.senderOs.toUpperCase()})` : ''} wants to send you files
              </p>
            </div>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={() => {
              sounds.playClick();
              onDecline(request);
            }}
            aria-label="Decline transfer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Summary Banner: File Count & Total Size */}
        <div className="incoming-summary-banner">
          <div className="incoming-summary-stat">
            <Files size={16} className="text-cyan" />
            <span>
              <strong>{totalFiles}</strong> {totalFiles === 1 ? 'File' : 'Files'}
            </span>
          </div>
          <span className="incoming-summary-dot">•</span>
          <div className="incoming-summary-stat">
            <DownloadCloud size={16} className="text-emerald" />
            <span>
              Total Size: <strong>{formatBytes(totalSize)}</strong>
            </span>
          </div>
        </div>

        {/* Scrollable File Breakdown */}
        <div className="incoming-file-list">
          {files.map((file, idx) => (
            <div key={`${file.name}-${idx}`} className="incoming-file-row">
              <div className="incoming-file-icon">
                {getFileIcon(file.mimeType, file.name)}
              </div>
              <span className="incoming-file-name" title={file.name}>
                {file.name}
              </span>
              <span className="incoming-file-size">
                {formatBytes(file.size || 0)}
              </span>
            </div>
          ))}
        </div>

        <div className="modal-footer incoming-transfer-footer">
          <button
            type="button"
            className="btn-secondary incoming-decline-btn"
            onClick={() => {
              sounds.playClick();
              onDecline(request);
            }}
          >
            <X size={16} />
            <span>Decline</span>
          </button>
          <button
            type="button"
            className="btn-primary incoming-accept-btn"
            onClick={() => {
              sounds.playSuccess();
              onAccept(request);
            }}
          >
            <Check size={16} />
            <span>Accept ({formatBytes(totalSize)})</span>
          </button>
        </div>
      </div>
    </div>
  );
}
