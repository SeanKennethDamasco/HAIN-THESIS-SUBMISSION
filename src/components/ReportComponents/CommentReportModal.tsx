import React from 'react';
import type { CommentReportType } from './CommentReports';

interface ModalProps {
  report: CommentReportType | null;
  onClose: () => void;
  onIgnore: (id: number) => void;
  onKeepOnline: (id: number) => void;
  onDeleteAndFlag: (id: number) => void;
}

const CommentReportModal: React.FC<ModalProps> = ({
  report,
  onClose,
  onIgnore,
  onKeepOnline,
  onDeleteAndFlag,
}) => {
  if (!report) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      style={{ animation: 'fadeIn 0.2s ease' }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl shadow-2xl"
        style={{
          width: '540px',
          maxHeight: '90vh',
          overflowY: 'auto',
          animation: 'slideUp 0.25s ease',
        }}
      >

        {/* Header */}
        <div className="flex items-start justify-between px-6 pt-6 pb-4">
          <div className="flex items-center gap-3">
            {/* ✅ Fixed warning icon — orange tinted background, no white box */}
            <div
              className="rounded-full flex items-center justify-center flex-shrink-0"
              style={{ width: '40px', height: '40px', backgroundColor: '#ffedd5' }}
            >
              <div
                className="rounded-full flex items-center justify-center flex-shrink-0"
                style={{ width: '40px', height: '40px', backgroundColor: '#fff7ed' }}
              >
                <span style={{ color: '#f97316', fontSize: '18px' }}>⚠️</span>
              </div>
            </div>
            <div>
              <h2 style={{ fontSize: '15px', fontWeight: 700, color: '#111827' }}>
                Review Reported Comment
              </h2>
              <p style={{ fontSize: '11px', color: '#9ca3af', marginTop: '2px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Report ID: {report.reportId} •{' '}
                <span style={{ color: '#f97316', fontWeight: 700 }}>
                  Status: {report.status}
                </span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            style={{ color: '#9ca3af', fontSize: '20px', lineHeight: 1 }}
            className="hover:text-gray-700 transition-colors mt-1"
          >
            ✕
          </button>
        </div>

        <div className="px-6 pb-3" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

          {/* Report Details */}
          <div>
            <p style={{ fontSize: '11px', fontWeight: 700, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '8px' }}>
              Report Details
            </p>
            <div style={{ backgroundColor: '#fef2f2', borderRadius: '12px', padding: '16px' }}>
              <p style={{ fontSize: '13px', fontWeight: 700, color: '#ef4444', marginBottom: '4px' }}>
                Reason: {report.reason}
              </p>
              <p style={{ fontSize: '11px', color: '#6b7280', marginBottom: '8px' }}>
                Reported by:{' '}
                <span style={{ fontWeight: 600, color: '#374151' }}>
                  {report.reportedBy}
                </span>{' '}
                • {report.reportedAt}
              </p>
              <p style={{ fontSize: '13px', color: '#374151', lineHeight: '1.6' }}>
                "{report.reportDescription}"
              </p>
            </div>
          </div>

          {/* Comment Content */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
              <p style={{ fontSize: '11px', fontWeight: 700, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                Comment Content
              </p>
              <span style={{
                fontSize: '10px',
                backgroundColor: '#f0fdf4',
                color: '#15803d',
                fontWeight: 700,
                padding: '3px 10px',
                borderRadius: '999px',
                border: '1px solid #bbf7d0',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}>
                🍴 Commented in: {report.commentedIn}
              </span>
            </div>

            <div style={{ backgroundColor: '#f9fafb', borderRadius: '12px', padding: '20px' }}>
              {/* Quote mark */}
              <p style={{ fontSize: '48px', color: '#e5e7eb', fontFamily: 'serif', lineHeight: 1, marginBottom: '-4px' }}>
                "
              </p>
              <p style={{ fontSize: '14px', color: '#1f2937', lineHeight: '1.7', padding: '0 4px', marginBottom: '20px' }}>
                {report.fullComment}
              </p>

              {/* Author row */}
              <div style={{ borderTop: '1px solid #e5e7eb', paddingTop: '16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <img
                      src={report.avatar}
                      alt={report.author}
                      style={{ width: '36px', height: '36px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
                    />
                    <div>
                      <p style={{ fontSize: '13px', fontWeight: 700, color: '#111827' }}>
                        {report.author}
                      </p>
                      <p style={{ fontSize: '11px', color: '#9ca3af', marginTop: '1px' }}>
                        Member since {report.authorSince} • {report.totalComments} total comments
                      </p>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                    <div style={{ textAlign: 'center' }}>
                      <p style={{ fontSize: '18px', fontWeight: 700, color: '#f97316', lineHeight: 1 }}>
                        {report.priorFlags}
                      </p>
                      <p style={{ fontSize: '9px', color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.06em', marginTop: '3px' }}>
                        Prior Flags
                      </p>
                    </div>
                    <button
                      style={{ fontSize: '11px', fontWeight: 700, color: '#f97316' }}
                      className="hover:underline transition-colors"
                    >
                      View Profile
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '16px 24px',
          marginTop: '8px',
          borderTop: '1px solid #f3f4f6',
        }}>
          <button
            onClick={() => onIgnore(report.id)}
            style={{ fontSize: '13px', fontWeight: 600, color: '#9ca3af' }}
            className="hover:text-gray-700 transition-colors"
          >
            Ignore Report
          </button>
          <div style={{ display: 'flex', gap: '12px' }}>
            <button
              onClick={() => onKeepOnline(report.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '10px 20px',
                backgroundColor: '#14532d',
                color: 'white',
                fontSize: '13px',
                fontWeight: 700,
                borderRadius: '12px',
                border: 'none',
                cursor: 'pointer',
              }}
              className="hover:opacity-90 active:scale-95 transition-all"
            >
              ✓ Keep Online
            </button>

            {/* ✅ Delete & Flag with Flaticon flag icon */}
            <button
              onClick={() => onDeleteAndFlag(report.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '10px 20px',
                backgroundColor: '#f97316',
                color: 'white',
                fontSize: '13px',
                fontWeight: 700,
                borderRadius: '12px',
                border: 'none',
                cursor: 'pointer',
              }}
              className="hover:opacity-90 active:scale-95 transition-all"
            >
              <img
                src="https://cdn-icons-png.flaticon.com/512/11367/11367781.png"
                alt="flag"
                style={{
                  width: '16px',
                  height: '16px',
                  filter: 'brightness(0) invert(1)',
                }}
              />
              Delete & Flag
            </button>
          </div>
        </div>
      </div>

      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes slideUp {
          from { opacity: 0; transform: translateY(24px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </div>
  );
};

export default CommentReportModal;