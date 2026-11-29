import { create } from 'zustand';
import { apiUrl } from '../services/apiBase';
import { isSupabaseConfigured, supabase } from '../services/supabaseClient';

export interface AuthUser {
  id: string;
  username?: string | null;
  email?: string | null;
  display_name?: string | null;
  provider?: string;
}

const AUTH_KEY = 'verve-auth-session-v1';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface AuthState {
  user: AuthUser | null;
  token: string | null;
  loading: boolean;
  error: string | null;
  notice: string | null;

  initAuth: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<boolean>;
  registerWithEmail: (email: string, password: string, displayName?: string) => Promise<boolean>;
  sendEmailOtp: (email: string) => Promise<boolean>;
  verifyEmailOtp: (email: string, code: string) => Promise<boolean>;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  clearMessages: () => void;
}

function getOAuthRedirectUrl(): string {
  if (typeof window === 'undefined') return 'https://music-app-verve-964u.vercel.app';
  const { origin, protocol, hostname, port } = window.location;
  if (protocol === 'capacitor:' || protocol === 'file:' || (hostname === 'localhost' && port !== '5173')) {
    return 'https://music-app-verve-964u.vercel.app';
  }
  return origin;
}

function formatAuthError(rawMsg: string): string {
  const m = rawMsg.toLowerCase();
  if (m.includes('invalid login credentials')) return 'Incorrect email or password. Try Email Code if you forgot it.';
  if (m.includes('email not confirmed')) return 'Please verify your email link first, or sign in with a 6-digit Email Code.';
  if (m.includes('already registered') || m.includes('already exists')) {
    return 'An account with this email already exists — sign in or use Email Code.';
  }
  if (m.includes('rate limit') || m.includes('too many')) return 'Too many attempts. Wait 60 seconds and try again.';
  if (m.includes('expired') || m.includes('invalid') && m.includes('otp')) return 'Invalid or expired 6-digit code. Request a new code.';
  return rawMsg;
}

function loadStoredSession(): { user: AuthUser | null; token: string | null } {
  try {
    const raw = localStorage.getItem(AUTH_KEY);
    if (raw) return JSON.parse(raw) as { user: AuthUser | null; token: string | null };
  } catch {
    // ignore
  }
  return { user: null, token: null };
}

function persistSession(user: AuthUser | null, token: string | null) {
  try {
    if (user && token) {
      localStorage.setItem(AUTH_KEY, JSON.stringify({ user, token }));
    } else {
      localStorage.removeItem(AUTH_KEY);
    }
  } catch {
    // ignore
  }
}

export const useAuthStore = create<AuthState>((set, get) => {
  const stored = loadStoredSession();

  return {
    user: stored.user,
    token: stored.token,
    loading: false,
    error: null,
    notice: null,

    clearMessages: () => set({ error: null, notice: null }),

    initAuth: async () => {
      if (supabase) {
        supabase.auth.onAuthStateChange((_event, session) => {
          if (session?.user) {
            const u: AuthUser = {
              id: session.user.id,
              email: session.user.email,
              display_name:
                (session.user.user_metadata?.full_name as string) ||
                (session.user.user_metadata?.name as string) ||
                session.user.email?.split('@')[0] ||
                'Verve Member',
              provider: session.user.app_metadata?.provider || 'supabase',
            };
            persistSession(u, session.access_token);
            set({ user: u, token: session.access_token });
          }
        });

        const { data } = await supabase.auth.getSession();
        const session = data.session;
        if (session?.user) {
          const u: AuthUser = {
            id: session.user.id,
            email: session.user.email,
            display_name:
              (session.user.user_metadata?.full_name as string) ||
              (session.user.user_metadata?.name as string) ||
              session.user.email?.split('@')[0] ||
              'Verve Member',
            provider: session.user.app_metadata?.provider || 'supabase',
          };
          persistSession(u, session.access_token);
          set({ user: u, token: session.access_token });
          return;
        }
      }

      const token = get().token;
      if (!token) return;
      try {
        const res = await fetch(apiUrl('/api/auth/me'), {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = (await res.json()) as { user: AuthUser | null };
          if (data.user) {
            set({ user: data.user });
          } else {
            persistSession(null, null);
            set({ user: null, token: null });
          }
        }
      } catch {
        // offline fallback keeps stored user
      }
    },

    loginWithEmail: async (rawEmail, password) => {
      const email = rawEmail.trim().toLowerCase();
      if (!EMAIL_RE.test(email)) {
        set({ error: 'Please enter a valid email address.', notice: null });
        return false;
      }
      set({ loading: true, error: null, notice: null });
      try {
        if (supabase && isSupabaseConfigured) {
          const { data, error } = await supabase.auth.signInWithPassword({ email, password });
          if (error) throw new Error(error.message);
          if (data.session && data.user) {
            const u: AuthUser = {
              id: data.user.id,
              email: data.user.email,
              display_name:
                (data.user.user_metadata?.full_name as string) ||
                data.user.email?.split('@')[0] ||
                'Verve Member',
              provider: 'supabase-email',
            };
            persistSession(u, data.session.access_token);
            set({ user: u, token: data.session.access_token, loading: false });
            return true;
          }
        }

        const res = await fetch(apiUrl('/api/auth/login'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: email, password }),
        });
        const data = (await res.json()) as { access_token?: string; user?: AuthUser; detail?: string };
        if (!res.ok || !data.access_token || !data.user) {
          throw new Error(data.detail || 'Invalid email or password');
        }
        persistSession(data.user, data.access_token);
        set({ user: data.user, token: data.access_token, loading: false });
        return true;
      } catch (err) {
        set({
          loading: false,
          error: formatAuthError(err instanceof Error ? err.message : 'Sign in failed'),
        });
        return false;
      }
    },

    registerWithEmail: async (rawEmail, password, displayName) => {
      const email = rawEmail.trim().toLowerCase();
      if (!EMAIL_RE.test(email)) {
        set({ error: 'Please enter a valid email address.', notice: null });
        return false;
      }
      if (password.length < 6) {
        set({ error: 'Password must be at least 6 characters.', notice: null });
        return false;
      }
      set({ loading: true, error: null, notice: null });
      try {
        if (supabase && isSupabaseConfigured) {
          const { data, error } = await supabase.auth.signUp({
            email,
            password,
            options: {
              emailRedirectTo: getOAuthRedirectUrl(),
              data: { full_name: displayName?.trim() || email.split('@')[0] },
            },
          });
          if (error) throw new Error(error.message);
          if (data.session && data.user) {
            const u: AuthUser = {
              id: data.user.id,
              email: data.user.email,
              display_name: displayName?.trim() || data.user.email?.split('@')[0] || 'Verve Member',
              provider: 'supabase-email',
            };
            persistSession(u, data.session.access_token);
            set({ user: u, token: data.session.access_token, loading: false });
            return true;
          }
          set({
            loading: false,
            notice: 'Verification email sent! Check your inbox/spam or use Email Code to sign in right away.',
          });
          return false;
        }

        const res = await fetch(apiUrl('/api/auth/register'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: email, password, displayName: displayName?.trim() }),
        });
        const data = (await res.json()) as { access_token?: string; user?: AuthUser; detail?: string };
        if (!res.ok || !data.access_token || !data.user) {
          throw new Error(data.detail || 'Account creation failed');
        }
        persistSession(data.user, data.access_token);
        set({ user: data.user, token: data.access_token, loading: false });
        return true;
      } catch (err) {
        set({
          loading: false,
          error: formatAuthError(err instanceof Error ? err.message : 'Registration failed'),
        });
        return false;
      }
    },

    sendEmailOtp: async (rawEmail) => {
      const email = rawEmail.trim().toLowerCase();
      if (!EMAIL_RE.test(email)) {
        set({ error: 'Please enter a valid email address.', notice: null });
        return false;
      }
      if (!supabase || !isSupabaseConfigured) {
        set({ error: 'Email OTP requires Supabase configuration.', notice: null });
        return false;
      }
      set({ loading: true, error: null, notice: null });
      try {
        const { error } = await supabase.auth.signInWithOtp({
          email,
          options: {
            shouldCreateUser: true,
            emailRedirectTo: getOAuthRedirectUrl(),
          },
        });
        if (error) throw new Error(error.message);
        set({
          loading: false,
          notice: `Code sent to ${email}. Enter the verification code from your email (or click the magic link).`,
        });
        return true;
      } catch (err) {
        set({
          loading: false,
          error: formatAuthError(err instanceof Error ? err.message : 'Could not send verification email'),
        });
        return false;
      }
    },

    verifyEmailOtp: async (rawEmail, rawCode) => {
      const email = rawEmail.trim().toLowerCase();
      const token = rawCode.trim();
      if (!EMAIL_RE.test(email) || token.length < 6) {
        set({ error: 'Enter your email and the 6-digit code sent to your inbox.', notice: null });
        return false;
      }
      if (!supabase || !isSupabaseConfigured) {
        set({ error: 'Email OTP requires Supabase configuration.', notice: null });
        return false;
      }
      set({ loading: true, error: null, notice: null });
      try {
        const { data, error } = await supabase.auth.verifyOtp({
          email,
          token,
          type: 'email',
        });
        if (error) throw new Error(error.message);
        if (data.session && data.user) {
          const u: AuthUser = {
            id: data.user.id,
            email: data.user.email,
            display_name:
              (data.user.user_metadata?.full_name as string) ||
              data.user.email?.split('@')[0] ||
              'Verve Member',
            provider: 'supabase-email-otp',
          };
          persistSession(u, data.session.access_token);
          set({ user: u, token: data.session.access_token, loading: false, notice: null });
          return true;
        }
        throw new Error('Verification succeeded but no session was returned.');
      } catch (err) {
        set({
          loading: false,
          error: formatAuthError(err instanceof Error ? err.message : 'Email code verification failed'),
        });
        return false;
      }
    },

    loginWithGoogle: async () => {
      if (!supabase) {
        set({
          error: 'Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to use Google Sign-In.',
        });
        return;
      }
      set({ loading: true, error: null, notice: null });
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: getOAuthRedirectUrl() },
      });
      if (error) {
        set({ loading: false, error: formatAuthError(error.message) });
      }
    },

    logout: async () => {
      if (supabase) {
        await supabase.auth.signOut();
      }
      persistSession(null, null);
      set({ user: null, token: null, error: null, notice: null });
    },
  };
});
