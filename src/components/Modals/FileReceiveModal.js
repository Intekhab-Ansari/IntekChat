'use client';

import React from 'react';
import { Download, CheckCircle, FileText, X, Files } from 'lucide-react';
import { formatBytes } from '@/lib/peer';
import { sounds } from '@/lib/sound';

export default function FileReceiveModal({ fileData, onClose }) {
  if (!fileData) return null;

  const isBatch = Array.isArray(fileData.files) && fileData.files.length > 1;
  const filesList = isBatch ? fileData.files : [fileData];
  const totalSize = isBatch
    ? filesList.reduce((sum, f) => sum + (f.size || 0), 0)
    : (fileData.size || 0);

  const triggerDownload = (file) => {
    const a = document.createElement('a');
    a.href = file.url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleDownloadSingle = (file) => {
    sounds.playClick();
    triggerDownload(file);
    if (!isBatch) {
      onClose();
    }
  };

  const handleDownloadAll = () => {
    sounds.playClick();
    filesList.forEach((file, idx) => {
      setTimeout(() => {
        triggerDownload(file);
      }, idx * 180);
    });
    setTimeout(() => {
      onClose();
    }, filesList.length * 180 + 150);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card receive-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-group">
            <div className="receive-success-icon">
              <CheckCircle size={24} className="text-emerald" />
            </div>
            <div>
              <h3>
                {isBatch
                  ? `${filesList.length} Files Received!`
                  : fileData.autoDownloaded
                    ? 'Saved to Downloads!'
                    : 'File Received!'}
              </h3>
              <p>
                From: <strong>{fileData.senderName || 'Anonymous Peer'}</strong> • {formatBytes(totalSize)}
              </p>
            </div>
          </div>
          <button className="modal-close-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {isBatch ? (
          <div className="incoming-file-list">
            {filesList.map((file, idx) => (
              <div key={`${file.id || file.name}-${idx}`} className="incoming-file-row">
                <div className="incoming-file-icon">
                  <FileText size={16} className="text-cyan" />
                </div>
                <span className="incoming-file-name" title={file.name}>{file.name}</span>
                <span className="incoming-file-size">{formatBytes(file.size || 0)}</span>
                <button
                  type="button"
                  className="btn-secondary btn-compact"
                  onClick={() => handleDownloadSingle(file)}
                  title={`Download ${file.name}`}
                >
                  <Download size={13} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="receive-file-box">
            <div className="receive-file-icon">
              <FileText size={32} className="text-cyan" />
            </div>
            <div className="receive-file-meta">
              <span className="receive-filename" title={fileData.name}>{fileData.name}</span>
              <span className="receive-filesize">{formatBytes(fileData.size)}</span>
            </div>
          </div>
        )}

        <div className="modal-footer">
          {isBatch ? (
            <>
              <button type="button" className="btn-secondary" onClick={onClose}>
                Done
              </button>
              <button type="button" className="btn-primary" onClick={handleDownloadAll}>
                <Download size={15} />
                <span>Save All ({filesList.length} Files)</span>
              </button>
            </>
          ) : fileData.autoDownloaded ? (
            <>
              <button type="button" className="btn-secondary" onClick={() => handleDownloadSingle(fileData)} title="Download a second copy">
                <Download size={15} />
                <span>Download Again</span>
              </button>
              <button type="button" className="btn-primary" onClick={onClose}>
                <CheckCircle size={15} />
                <span>Done</span>
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn-secondary" onClick={onClose}>
                Dismiss
              </button>
              <button type="button" className="btn-primary" onClick={() => handleDownloadSingle(fileData)}>
                <Download size={15} />
                <span>Save to Disk</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
