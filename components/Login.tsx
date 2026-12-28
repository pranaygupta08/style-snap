import React, { useState } from 'react';
import { Sparkles, Lock, Mail, Loader2, AlertCircle, LogIn } from 'lucide-react';
import * as FirebaseService from '../services/firebase';

interface LoginProps {
  onLogin: (uid: string, email: string) => void;
}

export const Login: React.FC<LoginProps> = ({ onLogin }) => {
  const [isLoading, setIsLoading] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [showConsoleHint, setShowConsoleHint] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);
    setShowConsoleHint(false);

    try {
      if (FirebaseService.isCloudStorageEnabled()) {
         try {
           const userCredential = await FirebaseService.signInToCloud(email, password);
           
           // Auth successful
           setIsLoading(false);
           // We must use the UID for database operations to satisfy Security Rules
           const uid = userCredential.user.uid;
           const userEmail = userCredential.user.email || email;
           
           onLogin(uid, userEmail);

         } catch(cloudErr: any) {
           console.error("Auth error", cloudErr);
           let msg = "Authentication failed.";
           
           if (cloudErr.code === 'auth/invalid-credential' || cloudErr.code === 'auth/user-not-found' || cloudErr.code === 'auth/wrong-password') {
             msg = "Invalid email or password.";
           } else if (cloudErr.code === 'auth/email-already-in-use') {
             msg = "Email already in use.";
           } else if (cloudErr.code === 'auth/operation-not-allowed') {
             msg = "Email/Password provider is not enabled in Firebase Console.";
             setShowConsoleHint(true);
           }
           
           setError(msg);
           setIsLoading(false);
         }
      } else {
         // Offline Fallback (Mock)
         await new Promise(resolve => setTimeout(resolve, 1000));
         setIsLoading(false);
         // For offline mode, use email as both UID and Email
         onLogin(email, email);
      }
    } catch (err) {
      setIsLoading(false);
      setError('An unexpected error occurred.');
    }
  };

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

        {/* Login Card */}
        <div className="backdrop-blur-xl bg-white/5 p-8 rounded-3xl border border-white/10 shadow-2xl relative overflow-hidden">
          {/* Glossy effect */}
          <div className="absolute inset-0 bg-gradient-to-b from-white/5 to-transparent pointer-events-none" />

          <div className="mb-6 relative z-10 text-center">
            <h2 className="text-xl font-medium text-white">Welcome Back</h2>
            <p className="text-gray-500 text-sm mt-1">Please sign in to continue</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5 relative z-10">
            
            {error && (
              <div className="flex flex-col gap-2 p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-red-200 text-sm mb-4 animate-in slide-in-from-top-2">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{error}</span>
                </div>
                {showConsoleHint && (
                  <div className="ml-6 text-xs text-red-300 opacity-80 border-t border-red-500/20 pt-2 mt-1">
                    Tip: Go to Firebase Console &rarr; Build &rarr; Authentication &rarr; Sign-in method &rarr; Enable Email/Password.
                  </div>
                )}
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

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-400 ml-1">Password</label>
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

            <button
              type="submit"
              disabled={isLoading}
              className="w-full bg-pink-600 hover:bg-pink-700 text-white font-medium py-3.5 rounded-xl transition-all shadow-lg shadow-pink-900/30 flex items-center justify-center gap-2 mt-4 group"
            >
              {isLoading ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <>
                  Sign In
                  <LogIn className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="mt-8 relative">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-gray-700"></div>
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="px-2 bg-[#161616] text-gray-500 rounded">Or continue with</span>
            </div>
          </div>

          <div className="mt-6 flex justify-center relative z-10">
             <button type="button" disabled className="flex w-full items-center justify-center gap-2 py-2.5 bg-white/5 border border-gray-700 rounded-xl opacity-50 cursor-not-allowed">
                <svg className="w-5 h-5 grayscale" viewBox="0 0 24 24" fill="currentColor"><path d="M12.545,10.239v3.821h5.445c-0.712,2.315-2.647,3.972-5.445,3.972c-3.332,0-6.033-2.701-6.033-6.032s2.701-6.032,6.033-6.032c1.498,0,2.866,0.549,3.921,1.453l2.814-2.814C17.503,2.988,15.139,2,12.545,2C7.021,2,2.543,6.477,2.543,12s4.478,10,10.002,10c8.396,0,10.249-7.85,9.426-11.748L12.545,10.239z"/></svg>
                <span className="text-sm font-medium">Google (Disabled)</span>
             </button>
          </div>
        </div>
        
        <p className="text-center text-gray-600 text-xs mt-8">
          By continuing, you agree to our Terms of Service & Privacy Policy.
        </p>
      </div>
    </div>
  );
};