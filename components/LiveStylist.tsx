import React, { useEffect, useRef, useState, useMemo } from 'react';
import { GoogleGenAI, LiveServerMessage, Modality } from '@google/genai';
import { Mic, MicOff, Radio, XCircle, Sparkles, Send, Bot, User, Globe, ArrowLeft, Loader2, StopCircle, ChevronDown } from 'lucide-react';
import { base64ToBytes, createPcmBlob, decodeAudioData } from '../services/audioUtils';
import { ClothingItem } from '../types';

interface LiveStylistProps {
  wardrobeItems: ClothingItem[];
  onClose?: () => void;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: number;
  sources?: { uri: string; title: string }[];
}

export const LiveStylist: React.FC<LiveStylistProps> = ({ wardrobeItems, onClose }) => {
  const [mode, setMode] = useState<'CHAT' | 'VOICE'>('CHAT');
  
  // --- CHAT STATE ---
  const [messages, setMessages] = useState<ChatMessage[]>(() => [{
    id: 'intro',
    role: 'model',
    text: "Hi! I'm Vogue, your personal AI stylist. I can see your wardrobe collection. Ask me for outfit ideas, fashion advice, or current trends!",
    timestamp: Date.now()
  }]);
  const [inputText, setInputText] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // --- VOICE STATE ---
  const [isVoiceActive, setIsVoiceActive] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [isTalking, setIsTalking] = useState(false);
  
  // Refs for audio handling
  const audioContextRef = useRef<AudioContext | null>(null);
  const inputContextRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const sourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const sessionRef = useRef<Promise<any> | null>(null);

  // --- COMMON HELPERS ---
  const wardrobeContext = useMemo(() => {
    if (wardrobeItems.length === 0) return "The user's wardrobe is currently empty.";
    return `The user has the following items in their wardrobe: \n${wardrobeItems.map(i => 
      `- ${i.color} ${i.category}: ${i.description} (Tags: ${i.tags.join(', ')})`
    ).join('\n')}`;
  }, [wardrobeItems]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // --- CHAT LOGIC ---
  const handleSendMessage = async () => {
    if (!inputText.trim()) return;

    const userMsg: ChatMessage = {
      id: Date.now().toString(),
      role: 'user',
      text: inputText,
      timestamp: Date.now()
    };

    setMessages(prev => [...prev, userMsg]);
    setInputText('');
    setIsTyping(true);

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      
      // We use a fresh model instance for chat to allow search grounding
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: [
          ...messages.filter(m => m.id !== 'intro').map(m => ({
            role: m.role,
            parts: [{ text: m.text }]
          })),
          { role: 'user', parts: [{ text: inputText }] }
        ],
        config: {
          systemInstruction: `You are Vogue, an expert fashion stylist. 
          ${wardrobeContext}
          
          Your goal is to help the user dress better using their OWN clothes, but also suggest missing pieces if necessary.
          You have access to Google Search to find current weather, trends, or celebrity styles.
          Always prioritize items from the user's wardrobe in your suggestions.
          Keep responses friendly, stylish, and concise (under 150 words usually).`,
          tools: [{ googleSearch: {} }] // Enable Internet Access
        }
      });

      const responseText = response.text || "I'm having trouble thinking of a style right now.";
      
      // Extract search sources if available
      const sources = response.candidates?.[0]?.groundingMetadata?.groundingChunks
        ?.map((chunk: any) => chunk.web ? { uri: chunk.web.uri, title: chunk.web.title } : null)
        .filter(Boolean) as { uri: string; title: string }[];

      const modelMsg: ChatMessage = {
        id: (Date.now() + 1).toString(),
        role: 'model',
        text: responseText,
        timestamp: Date.now(),
        sources: sources
      };

      setMessages(prev => [...prev, modelMsg]);

    } catch (error) {
      console.error("Chat error", error);
      setMessages(prev => [...prev, {
        id: Date.now().toString(),
        role: 'model',
        text: "Sorry, I couldn't connect to the fashion server. Please try again.",
        timestamp: Date.now()
      }]);
    } finally {
      setIsTyping(false);
    }
  };

  // --- VOICE LOGIC (LIVE API) ---
  const cleanupVoice = () => {
    setIsVoiceActive(false);
    setIsTalking(false);

    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    
    if (sourceRef.current) {
      sourceRef.current.disconnect();
      sourceRef.current = null;
    }

    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }

    if (inputContextRef.current) {
      inputContextRef.current.close();
      inputContextRef.current = null;
    }
  };

  // Cleanup on unmount or mode switch
  useEffect(() => {
    return () => cleanupVoice();
  }, []);

  const startVoiceSession = async () => {
    setMode('VOICE');
    try {
      setVoiceError(null);
      
      // Initialize Audio Contexts
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      audioContextRef.current = new AudioContextClass({ sampleRate: 24000 });
      inputContextRef.current = new AudioContextClass({ sampleRate: 16000 });
      
      const outputNode = audioContextRef.current.createGain();
      outputNode.connect(audioContextRef.current.destination);

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      
      const sessionPromise = ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-09-2025',
        callbacks: {
          onopen: () => {
            console.log('Live Session Opened');
            setIsVoiceActive(true);
            
            if (!inputContextRef.current || !streamRef.current) return;
            
            const source = inputContextRef.current.createMediaStreamSource(streamRef.current);
            sourceRef.current = source;
            
            const processor = inputContextRef.current.createScriptProcessor(4096, 1, 1);
            processorRef.current = processor;
            
            processor.onaudioprocess = (e) => {
              const inputData = e.inputBuffer.getChannelData(0);
              const pcmBlob = createPcmBlob(inputData);
              sessionPromise.then(session => {
                session.sendRealtimeInput({ media: pcmBlob });
              });
            };
            
            source.connect(processor);
            processor.connect(inputContextRef.current.destination);
          },
          onmessage: async (message: LiveServerMessage) => {
            const base64Audio = message.serverContent?.modelTurn?.parts?.[0]?.inlineData?.data;
            
            if (base64Audio) {
              setIsTalking(true);
              if (!audioContextRef.current) return;

              const ctx = audioContextRef.current;
              nextStartTimeRef.current = Math.max(nextStartTimeRef.current, ctx.currentTime);
              
              const audioBytes = base64ToBytes(base64Audio);
              const audioBuffer = await decodeAudioData(audioBytes, ctx, 24000, 1);
              
              const source = ctx.createBufferSource();
              source.buffer = audioBuffer;
              source.connect(outputNode);
              
              source.addEventListener('ended', () => {
                sourcesRef.current.delete(source);
                if (sourcesRef.current.size === 0) setIsTalking(false);
              });

              source.start(nextStartTimeRef.current);
              nextStartTimeRef.current += audioBuffer.duration;
              sourcesRef.current.add(source);
            }

            if (message.serverContent?.interrupted) {
              sourcesRef.current.forEach(s => s.stop());
              sourcesRef.current.clear();
              nextStartTimeRef.current = 0;
              setIsTalking(false);
            }
          },
          onclose: () => {
            console.log('Live Session Closed');
            cleanupVoice();
            setMode('CHAT'); // Go back to chat on close
          },
          onerror: (e) => {
            console.error('Live Session Error', e);
            setVoiceError("Connection lost.");
            cleanupVoice();
          }
        },
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } }
          },
          systemInstruction: `You are a high-energy, helpful fashion stylist named Vogue. 
          ${wardrobeContext}
          Help the user pick outfits from their wardrobe. Be concise and conversational.`,
        }
      });
      
      sessionRef.current = sessionPromise;

    } catch (err: any) {
      console.error(err);
      setVoiceError("Could not start voice session.");
      setMode('CHAT');
    }
  };

  const handleStopVoice = () => {
    cleanupVoice();
    setMode('CHAT');
  };

  // --- RENDER ---
  return (
    <div className="flex flex-col h-full bg-gray-900 relative overflow-hidden">
      
      {/* HEADER for Overlay Mode */}
      {onClose && (
        <div className="bg-gray-900 border-b border-gray-800 p-4 flex justify-between items-center z-50">
           <div className="flex items-center gap-2">
             <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-pink-600 to-indigo-600 flex items-center justify-center">
                <Sparkles className="w-4 h-4 text-white" />
             </div>
             <span className="font-light text-white text-lg">AI Stylist</span>
           </div>
           <button onClick={onClose} className="p-2 text-gray-400 hover:text-white rounded-full hover:bg-gray-800 transition-colors">
             <ChevronDown className="w-6 h-6" />
           </button>
        </div>
      )}

      {/* VOICE MODE OVERLAY */}
      {mode === 'VOICE' && (
        <div className="absolute inset-0 z-50 bg-fashion-900/95 backdrop-blur-xl flex flex-col items-center justify-center animate-in fade-in duration-500">
           {/* Visualizer */}
           <div className="relative flex items-center justify-center w-64 h-64">
              <div className={`absolute inset-0 bg-pink-500/20 rounded-full blur-3xl transition-all duration-300 ${isTalking ? 'scale-150 opacity-50' : 'scale-100 opacity-20'}`} />
              
              <div className={`relative flex items-center justify-center w-32 h-32 rounded-full border-4 transition-all duration-300 ${isTalking ? 'border-pink-500 shadow-[0_0_50px_rgba(236,72,153,0.6)] scale-110' : 'border-gray-700'}`}>
                  {isTalking ? (
                    <div className="flex gap-1.5 h-16 items-center">
                      {[...Array(5)].map((_, i) => (
                        <div key={i} className="w-2.5 bg-pink-400 rounded-full animate-pulse" style={{ height: '80%', animationDelay: `${i * 0.15}s` }}></div>
                      ))}
                    </div>
                  ) : (
                    <Mic className="w-12 h-12 text-pink-500" />
                  )}
              </div>
           </div>

           <div className="text-center mt-8 space-y-2">
             <h2 className="text-2xl font-light text-white">Live Stylist</h2>
             <p className="text-gray-400 text-sm">{isTalking ? "Vogue is speaking..." : "Listening..."}</p>
             {voiceError && <p className="text-red-400 text-sm">{voiceError}</p>}
           </div>

           <button 
             onClick={handleStopVoice}
             className="mt-12 flex items-center gap-2 px-6 py-3 bg-gray-800 hover:bg-red-900/30 text-white hover:text-red-200 border border-gray-700 hover:border-red-500/50 rounded-full transition-all"
           >
             <StopCircle className="w-5 h-5" />
             <span>End Conversation</span>
           </button>
        </div>
      )}

      {/* CHAT MODE UI */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.map((msg) => (
          <div 
            key={msg.id} 
            className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            <div className={`max-w-[85%] md:max-w-[70%] rounded-2xl p-4 shadow-md ${
              msg.role === 'user' 
                ? 'bg-pink-600 text-white rounded-tr-none' 
                : 'bg-gray-800 text-gray-100 border border-gray-700 rounded-tl-none'
            }`}>
              <div className="flex items-center gap-2 mb-1 opacity-70">
                {msg.role === 'model' ? <Bot className="w-3 h-3" /> : <User className="w-3 h-3" />}
                <span className="text-[10px] uppercase font-bold tracking-wider">{msg.role === 'model' ? 'Vogue' : 'You'}</span>
              </div>
              
              <div className="whitespace-pre-wrap text-sm leading-relaxed">
                {msg.text}
              </div>

              {msg.sources && msg.sources.length > 0 && (
                <div className="mt-3 pt-2 border-t border-gray-600/50 space-y-1">
                   <div className="flex items-center gap-1 text-[10px] text-gray-400">
                     <Globe className="w-3 h-3" />
                     <span>Sources</span>
                   </div>
                   {msg.sources.map((src, idx) => (
                     <a 
                       key={idx} 
                       href={src.uri} 
                       target="_blank" 
                       rel="noreferrer"
                       className="block text-xs text-blue-400 hover:underline truncate"
                     >
                       {src.title || src.uri}
                     </a>
                   ))}
                </div>
              )}
            </div>
          </div>
        ))}
        {isTyping && (
           <div className="flex justify-start">
             <div className="bg-gray-800 rounded-2xl p-4 rounded-tl-none border border-gray-700 flex items-center gap-2">
               <Bot className="w-3 h-3 text-gray-500" />
               <div className="flex gap-1">
                 <div className="w-1.5 h-1.5 bg-gray-500 rounded-full animate-bounce"></div>
                 <div className="w-1.5 h-1.5 bg-gray-500 rounded-full animate-bounce delay-100"></div>
                 <div className="w-1.5 h-1.5 bg-gray-500 rounded-full animate-bounce delay-200"></div>
               </div>
             </div>
           </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* INPUT AREA */}
      <div className="p-4 bg-gray-900 border-t border-gray-800 flex items-end gap-2">
         <button 
           onClick={startVoiceSession}
           className="p-3 bg-gray-800 hover:bg-gray-700 text-pink-500 rounded-full border border-gray-700 transition-colors shrink-0"
           title="Start Voice Conversation"
         >
           <Mic className="w-5 h-5" />
         </button>

         <div className="flex-1 relative">
            <textarea
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if(e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSendMessage();
                }
              }}
              placeholder="Ask for an outfit idea..."
              className="w-full bg-gray-800 border border-gray-700 rounded-2xl py-3 pl-4 pr-12 text-white placeholder:text-gray-500 focus:outline-none focus:border-pink-500 resize-none h-[48px] max-h-32 scrollbar-hide"
            />
            <button 
              onClick={handleSendMessage}
              disabled={!inputText.trim() || isTyping}
              className="absolute right-2 bottom-1.5 p-1.5 bg-pink-600 hover:bg-pink-700 text-white rounded-full transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Send className="w-4 h-4" />
            </button>
         </div>
      </div>
    </div>
  );
};