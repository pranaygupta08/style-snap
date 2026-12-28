import React, { useState } from 'react';
import { Sparkles, Lock, Mail, Loader2, AlertCircle, LogIn, UserPlus, CheckCircle } from 'lucide-react';
import * as FirebaseService from '../services/firebase';

interface LoginProps {
  onLogin: (uid: string, email: string) => void;
}

type AuthMode = 'SIGN_IN' | 'SIGN_UP' | 'RESET';

export const Login: React.FC<LoginProps> = ({ onLogin }) => {
  const [mode, setMode] = useState<AuthMode>('SIGN_IN');
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showConsoleHint, setShowConsoleHint] = useState(false);

  const cloudEnabled = FirebaseService.isCloudStorageEnabled();

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setNotice(null);
    setShowConsoleHint(false);
  };

  const mapAuthError = (err: { code?: string }): string => {
    switch (err.code) {
      case 'auth/invalid-credential':
      case 'auth/user-not-found':
      case 'auth/wrong-password':
        return 'Invalid email or password.';
      case 'auth/email-already-in-use':
        return 'An account with this email already exists.';
      case 'auth/weak-password':
        return 'Password should be at least 6 characters.';
      case 'auth/invalid-email':
        return 'Please enter a valid email address.';
      case 'auth/too-many-requests':
        return 'Too many attempts. Please wait a moment and try again.';
      case 'auth/popup-closed-by-user':
        return 'Sign-in popup was closed before finishing.';
      case 'auth/operation-not-allowed':
        setShowConsoleHint(true);
        return 'This sign-in method is not enabled in Firebase Console.';
      default:
        return 'Authentication failed. Please try again.';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);
    setNotice(null);
    setShowConsoleHint(false);

    try {
      if (!cloudEnabled) {
        if (mode === 'RESET') {
          setNotice('Password reset is only available in online mode.');
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 300));
        onLogin(email, email);
        return;
      }

      if (mode === 'RESET') {
        await FirebaseService.resetPasswordInCloud(email);
        setNotice('Password reset email sent. Check your inbox (and spam folder).');
        return;
      }

      if (mode === 'SIGN_UP') {
        const userCredential = await FirebaseService.signUpToCloud(email, password);
        onLogin(userCredential.user.uid, userCredential.user.email || email);
        return;
      }

      const userCredential = await FirebaseService.signInToCloud(email, password);
      onLogin(userCredential.user.uid, userCredential.user.email || email);
    } catch (cloudErr: unknown) {
      console.error('Auth error', cloudErr);
      setError(mapAuthError(cloudErr as { code?: string }));
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (!cloudEnabled) {
      setError('Google Sign-In requires online Firebase configuration.');
      return;
    }

    setIsGoogleLoading(true);
    setError(null);
    setNotice(null);
    setShowConsoleHint(false);

    try {
      const result = await FirebaseService.signInWithGoogle();
      onLogin(result.user.uid, result.user.email || '');
    } catch (err: unknown) {
      console.error('Google sign-in error', err);
      setError(mapAuthError(err as { code?: string }));
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const title =
    mode === 'SIGN_UP'
      ? 'Create Account'
      : mode === 'RESET'
        ? 'Reset Password'
        : 'Welcome Back';

  const subtitle =
    mode === 'SIGN_UP'
      ? 'Start curating your digital wardrobe'
      : mode === 'RESET'
        ? 'We will send you a password reset link'
        : 'Please sign in to continue';

  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-[#0a0a0a] text-white p-6 relative overflow-hidden">
      {/* Ambient Background */}
      <div className="absolute top-[-20%] left-[-10%] w-[500px] h-[500px] bg-pink-600/20 rounded-full blur-[120px] pointer-events-none animate-pulse-slow" />
      <div className="absolute bottom-[-20%] right-[-10%] w-[500px] h-[500px] bg-indigo-600/20 rounded-full blur-[120px] pointer-events-none" />

      <div className="w-full max-w-md z-10 flex flex-col animate-in fade-in slide-in-from-bottom-8 duration-700">
        {/* Logo Section */}
        <div className="text-center mb-10">
          <div className="relative inline-flex items-center justify-center w-20 h-20 rounded-2xl bg-gradient-to-tr from-gray-800 to-black border border-gray-800 mb-6 shadow-2xl shadow-pink-500/20 group">
            <div className="absolute inset-0 bg-pink-500/20 blur-xl rounded-full opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
            <Sparkles className="w-10 h-10 text-pink-500 relative z-10" />
          </div>
          <h1 className="text-4xl font-light mb-3 tracking-wide bg-clip-text text-transparent bg-gradient-to-r from-white via-pink-100 to-gray-400">
            StyleSnapbyPG
          </h1>
          <p className="text-gray-400 font-light">Curate your digital wardrobe.</p>
        </div>

        {/* Auth Card */}
        <div className="backdrop-blur-xl bg-white/5 p-8 rounded-3xl border border-white/10 shadow-2xl relative overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-b from-white/5 to-transparent pointer-events-none" />

          <div className="mb-6 relative z-10 text-center">
            <h2 className="text-xl font-medium text-white">{title}</h2>
            <p className="text-gray-500 text-sm mt-1">{subtitle}</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5 relative z-10">
            {error && (
              <div className="flex flex-col gap-2 p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-red-200 text-sm animate-in slide-in-from-top-2">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{error}</span>
                </div>
                {showConsoleHint && (
                  <div className="ml-6 text-xs text-red-300 opacity-80 border-t border-red-500/20 pt-2 mt-1">
                    Tip: Enable this provider in Firebase Console &rarr; Authentication &rarr;
                    Sign-in method.
                  </div>
                )}
              </div>
            )}

            {notice && (
              <div className="flex items-center gap-2 p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-emerald-200 text-sm animate-in slide-in-from-top-2">
                <CheckCircle className="w-4 h-4 flex-shrink-0" />
                <span>{notice}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-400 ml-1">Email</label>
              <div className="relative group">
                <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 group-focus-within:text-pink-500 transition-colors">
                  <Mail className="w-5 h-5" />
                </div>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="fashionista@example.com"
                  className="w-full bg-black/40 border border-gray-700 text-white rounded-xl py-3 pl-10 pr-4 focus:outline-none focus:border-pink-500 focus:ring-1 focus:ring-pink-500 transition-all placeholder:text-gray-600"
                  required
                />
              </div>
            </div>

            {mode !== 'RESET' && (
              <div className="space-y-1.5">
                <div className="flex justify-between items-center ml-1">
                  <label className="text-xs font-medium text-gray-400">Password</label>
                  {mode === 'SIGN_IN' && (
                    <button
                      type="button"
                      onClick={() => switchMode('RESET')}
                      className="text-xs text-pink-400 hover:text-pink-300 transition-colors"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative group">
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 group-focus-within:text-pink-500 transition-colors">
                    <Lock className="w-5 h-5" />
                  </div>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-black/40 border border-gray-700 text-white rounded-xl py-3 pl-10 pr-4 focus:outline-none focus:border-pink-500 focus:ring-1 focus:ring-pink-500 transition-all placeholder:text-gray-600"
                    required
                    minLength={6}
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={isLoading || isGoogleLoading}
              className="w-full bg-pink-600 hover:bg-pink-700 disabled:opacity-60 text-white font-medium py-3.5 rounded-xl transition-all shadow-lg shadow-pink-900/30 flex items-center justify-center gap-2 mt-4"
            >
              {isLoading ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : mode === 'SIGN_UP' ? (
                <>
                  Create Account
                  <UserPlus className="w-4 h-4" />
                </>
              ) : mode === 'RESET' ? (
                'Send Reset Link'
              ) : (
                <>
                  Sign In
                  <LogIn className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          {mode !== 'RESET' && (
            <>
              <div className="mt-7 relative">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-gray-700"></div>
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="px-2 bg-[#161616] text-gray-500 rounded">Or continue with</span>
                </div>
              </div>

              <div className="mt-5 flex justify-center relative z-10">
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={isLoading || isGoogleLoading || !cloudEnabled}
                  className="flex w-full items-center justify-center gap-2 py-2.5 bg-white/5 hover:bg-white/10 border border-gray-700 rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isGoogleLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M12.545,10.239v3.821h5.445c-0.712,2.315-2.647,3.972-5.445,3.972c-3.332,0-6.033-2.701-6.033-6.032s2.701-6.032,6.033-6.032c1.498,0,2.866,0.549,3.921,1.453l2.814-2.814C17.503,2.988,15.139,2,12.545,2C7.021,2,2.543,6.477,2.543,12s4.478,10,10.002,10c8.396,0,10.249-7.85,9.426-11.748L12.545,10.239z" />
                    </svg>
                  )}
                  <span className="text-sm font-medium">Continue with Google</span>
                </button>
              </div>
            </>
          )}

          <div className="mt-6 text-center text-sm text-gray-400 relative z-10">
            {mode === 'SIGN_IN' ? (
              <>
                New here?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('SIGN_UP')}
                  className="text-pink-400 hover:text-pink-300 font-medium transition-colors"
                >
                  Create an account
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => switchMode('SIGN_IN')}
                className="text-pink-400 hover:text-pink-300 font-medium transition-colors"
              >
                Back to sign in
              </button>
            )}
          </div>
        </div>

        <p className="text-center text-gray-600 text-xs mt-8">
          By continuing, you agree to our Terms of Service &amp; Privacy Policy.
        </p>
      </div>
    </div>
  );
};
