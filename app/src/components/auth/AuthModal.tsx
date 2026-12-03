import React, { useState } from 'react';
import { CheckCircle2, KeyRound, Lock, Mail, X } from 'lucide-react';
import { useAuthStore } from '../../store/useAuthStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useUIStore } from '../../store/useUIStore';

interface AuthModalProps {
  onClose: () => void;
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  background: 'rgba(255, 255, 255, 0.07)',
  border: '1px solid rgba(255, 255, 255, 0.14)',
  borderRadius: 10,
  padding: '12px 14px',
  color: '#fff',
  fontSize: 15,
  minHeight: 46,
};

export const AuthModal: React.FC<AuthModalProps> = ({ onClose }) => {
  const [tab, setTab] = useState<'password' | 'otp'>('password');
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);

  const loading = useAuthStore((s) => s.loading);
  const error = useAuthStore((s) => s.error);
  const notice = useAuthStore((s) => s.notice);
  const loginWithEmail = useAuthStore((s) => s.loginWithEmail);
  const registerWithEmail = useAuthStore((s) => s.registerWithEmail);
  const sendEmailOtp = useAuthStore((s) => s.sendEmailOtp);
  const verifyEmailOtp = useAuthStore((s) => s.verifyEmailOtp);
  const loginWithGoogle = useAuthStore((s) => s.loginWithGoogle);
  const clearMessages = useAuthStore((s) => s.clearMessages);

  const hydrateFromBackend = useLibraryStore((s) => s.hydrateFromBackend);
  const showToast = useUIStore((s) => s.showToast);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = isRegister
      ? await registerWithEmail(email, password, displayName)
      : await loginWithEmail(email, password);
    if (ok) {
      await hydrateFromBackend();
      showToast(isRegister ? 'Welcome to Verve!' : 'Signed in to Verve');
      onClose();
    }
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await sendEmailOtp(email);
    if (ok) {
      setOtpSent(true);
      showToast('Check your email for your login code');
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await verifyEmailOtp(email, otpCode);
    if (ok) {
      await hydrateFromBackend();
      showToast('Email verified — signed in to Verve');
      onClose();
    }
  };

  return (
    <div
      className="modal-card"
      style={{ maxWidth: 440 }}
      onClick={(e) => e.stopPropagation()}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img src="/verve-icon.svg" alt="Verve" style={{ width: 32, height: 32 }} />
          <div>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Sign in to Verve</h2>
            <div style={{ fontSize: 12, color: 'var(--text-subdued)' }}>
              Email Authentication ($0 Free • Synced Across Devices)
            </div>
          </div>
        </div>
        <button className="encore-icon-btn" onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
      </div>

      {/* Email-only Auth Tabs */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <button
          type="button"
          className={`chip ${tab === 'password' ? 'selected' : ''}`}
          style={{ flex: 1, justifyContent: 'center', minHeight: 38 }}
          onClick={() => {
            setTab('password');
            clearMessages();
          }}
        >
          <Mail size={14} /> Email &amp; Password
        </button>
        <button
          type="button"
          className={`chip ${tab === 'otp' ? 'selected' : ''}`}
          style={{ flex: 1, justifyContent: 'center', minHeight: 38 }}
          onClick={() => {
            setTab('otp');
            clearMessages();
          }}
        >
          <KeyRound size={14} /> Email Code
        </button>
      </div>

      {error && (
        <div
          role="alert"
          style={{
            backgroundColor: 'rgba(237, 44, 63, 0.16)',
            border: '1px solid rgba(243, 114, 127, 0.45)',
            color: '#fda4af',
            padding: '10px 12px',
            borderRadius: 10,
            fontSize: 13,
            marginBottom: 14,
          }}
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          style={{
            backgroundColor: 'var(--verve-accent-soft, rgba(223, 167, 80, 0.14))',
            border: '1px solid var(--verve-accent-border, rgba(223, 167, 80, 0.42))',
            color: '#efc278',
            padding: '10px 12px',
            borderRadius: 10,
            fontSize: 13,
            marginBottom: 14,
            display: 'flex',
            alignItems: 'flex-start',
            gap: 8,
          }}
        >
          <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{notice}</span>
        </div>
      )}

      {tab === 'password' ? (
        <form onSubmit={handlePasswordSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <input
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            required
            style={inputStyle}
          />
          {isRegister && (
            <input
              type="text"
              autoComplete="name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Display name (optional)"
              style={inputStyle}
            />
          )}
          <input
            type="password"
            autoComplete={isRegister ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={isRegister ? 'Create password (6+ characters)' : 'Password'}
            minLength={6}
            required
            style={inputStyle}
          />

          <button
            type="submit"
            disabled={loading}
            className="encore-btn encore-btn-green"
            style={{ height: 46, fontSize: 15, marginTop: 4 }}
          >
            <Lock size={15} />
            {loading ? 'Authenticating...' : isRegister ? 'Create Verve Account' : 'Sign In with Email'}
          </button>

          <button
            type="button"
            onClick={() => {
              setIsRegister((v) => !v);
              clearMessages();
            }}
            style={{ fontSize: 13, color: 'var(--text-subdued)', marginTop: 4, minHeight: 36 }}
          >
            {isRegister ? 'Already have an account? Sign in' : 'New to Verve? Create account with Email'}
          </button>
        </form>
      ) : (
        <form onSubmit={otpSent ? handleVerifyOtp : handleSendOtp} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <input
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            required
            disabled={otpSent}
            style={inputStyle}
          />

          {otpSent && (
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value)}
              placeholder="Enter 6-digit Email Code"
              required
              style={{
                ...inputStyle,
                border: '1px solid var(--verve-accent-border, rgba(223, 167, 80, 0.48))',
                fontSize: 17,
                letterSpacing: '0.2em',
                textAlign: 'center',
              }}
            />
          )}

          <button
            type="submit"
            disabled={loading}
            className="encore-btn encore-btn-green"
            style={{ height: 46, fontSize: 15, marginTop: 4 }}
          >
            {loading ? 'Sending...' : otpSent ? 'Verify Email Code' : 'Send Login Code to Email'}
          </button>

          {otpSent && (
            <button
              type="button"
              onClick={() => {
                setOtpSent(false);
                setOtpCode('');
                clearMessages();
              }}
              style={{ fontSize: 13, color: 'var(--text-subdued)', minHeight: 36 }}
            >
              Change email address
            </button>
          )}
        </form>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '18px 0 14px' }}>
        <div style={{ flex: 1, height: 1, background: 'rgba(255,255,255,0.12)' }} />
        <span style={{ fontSize: 12, color: 'var(--text-subdued)' }}>OR</span>
        <div style={{ flex: 1, height: 1, background: 'rgba(255,255,255,0.12)' }} />
      </div>

      <button
        type="button"
        onClick={() => void loginWithGoogle()}
        className="encore-btn encore-btn-bordered"
        style={{ width: '100%', height: 46, fontSize: 14 }}
      >
        Continue with Google
      </button>
    </div>
  );
};
