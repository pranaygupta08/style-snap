import React, { useState } from 'react';
import { ClothingItem } from '../types';
import { GoogleGenAI, Type } from '@google/genai';
import { normalizeWearScore } from '../services/wearScore';
import { Calendar, Sparkles, Loader2, Shirt, CheckCircle, ArrowRight, Activity } from 'lucide-react';

interface OccasionPlannerProps {
  wardrobeItems: ClothingItem[];
  onAcceptOutfit: (itemIds: string[]) => void;
}

const OCCASIONS = [
  "Casual Hangout", "Date Night", "Work / Office", "Wedding Guest", "Gym / Workout", "Party / Club", "Formal Event", "Beach / Vacation", "Job Interview"
];

export const OccasionPlanner: React.FC<OccasionPlannerProps> = ({ wardrobeItems, onAcceptOutfit }) => {
  // Input State
  const [occasion, setOccasion] = useState(OCCASIONS[0]);
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [vibe, setVibe] = useState('');
  
  // Logic State
  const [isGenerating, setIsGenerating] = useState(false);
  const [recommendation, setRecommendation] = useState<{
    itemIds: string[];
    reasoning: string;
    outfitName: string;
  } | null>(null);

  const [isAccepted, setIsAccepted] = useState(false);

  const handleGenerate = async () => {
    if (wardrobeItems.length === 0) {
      alert("Add items to your wardrobe first!");
      return;
    }

    setIsGenerating(true);
    setRecommendation(null);
    setIsAccepted(false);

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      
      const inventory = wardrobeItems.map(i => ({
        id: i.id,
        desc: i.description,
        color: i.color,
        category: i.category,
        tags: i.tags,
        score: normalizeWearScore(i.wearScore) // Let AI know condition
      }));

      const prompt = `
        You are a stylist.
        Wardrobe Inventory: ${JSON.stringify(inventory)}
        
        Task: Create the best outfit for the following occasion.
        Occasion: ${occasion}
        Date: ${date} (Consider potential weather if applicable conceptually)
        Vibe/Theme: ${vibe || "Not specified"}
        
        Rules:
        1. Select 2-4 items that make a complete outfit (Top + Bottom + Shoes, or Dress + Shoes, etc.).
        2. Prefer items with higher 'score' (condition) unless a lower score item fits the vibe perfectly.
        3. Explain why this outfit works.
        
        Return JSON format.
      `;

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: { parts: [{ text: prompt }] },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              itemIds: { type: Type.ARRAY, items: { type: Type.STRING } },
              reasoning: { type: Type.STRING },
              outfitName: { type: Type.STRING }
            },
            required: ['itemIds', 'reasoning', 'outfitName']
          }
        }
      });

      if (response.text) {
        const result = JSON.parse(response.text);
        setRecommendation(result);
      }

    } catch (error) {
      console.error("Planning failed", error);
      alert("AI Stylist is busy. Try again.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleConfirmWear = () => {
    if (recommendation) {
      onAcceptOutfit(recommendation.itemIds);
      setIsAccepted(true);
    }
  };

  const recommendedItems = recommendation 
    ? wardrobeItems.filter(item => recommendation.itemIds.includes(item.id))
    : [];

  if (isAccepted) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 bg-gray-900 text-center animate-in zoom-in duration-500">
        <div className="w-24 h-24 bg-green-500/20 rounded-full flex items-center justify-center mb-6">
          <CheckCircle className="w-12 h-12 text-green-500" />
        </div>
        <h2 className="text-3xl text-white font-light mb-2">Outfit Confirmed!</h2>
        <p className="text-gray-400 mb-8 max-w-sm">
          Enjoy your {occasion}! The wear score of these items has been updated based on usage.
        </p>
        <button 
          onClick={() => { setIsAccepted(false); setRecommendation(null); }}
          className="px-8 py-3 bg-gray-800 hover:bg-gray-700 text-white rounded-xl transition-colors border border-gray-700"
        >
          Plan Another Outfit
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-gray-900 p-6 overflow-y-auto">
      <h2 className="text-2xl font-light text-white mb-6 flex items-center gap-2">
        <Calendar className="w-6 h-6 text-pink-500" />
        Occasion Planner
      </h2>

      {!recommendation ? (
        <div className="max-w-xl mx-auto w-full space-y-6 bg-gray-800/50 p-6 rounded-2xl border border-gray-700/50">
           <div className="space-y-2">
             <label className="text-gray-400 text-sm font-medium ml-1">What's the Occasion?</label>
             <select 
               value={occasion}
               onChange={(e) => setOccasion(e.target.value)}
               className="w-full bg-gray-900 border border-gray-700 rounded-xl p-3 text-white focus:outline-none focus:border-pink-500"
             >
               {OCCASIONS.map(occ => <option key={occ} value={occ}>{occ}</option>)}
             </select>
           </div>

           <div className="space-y-2">
             <label className="text-gray-400 text-sm font-medium ml-1">Date of Event</label>
             <input 
               type="date" 
               value={date}
               onChange={(e) => setDate(e.target.value)}
               className="w-full bg-gray-900 border border-gray-700 rounded-xl p-3 text-white focus:outline-none focus:border-pink-500"
             />
           </div>

           <div className="space-y-2">
             <label className="text-gray-400 text-sm font-medium ml-1">Vibe / Theme (Optional)</label>
             <input 
               type="text" 
               value={vibe}
               onChange={(e) => setVibe(e.target.value)}
               placeholder="e.g. Boho chic, All Black, comfy for travel..."
               className="w-full bg-gray-900 border border-gray-700 rounded-xl p-3 text-white focus:outline-none focus:border-pink-500"
             />
           </div>

           <button 
             onClick={handleGenerate}
             disabled={isGenerating}
             className="w-full py-4 mt-4 bg-gradient-to-r from-pink-600 to-indigo-600 hover:from-pink-500 hover:to-indigo-500 text-white rounded-xl font-bold shadow-lg shadow-pink-900/30 flex items-center justify-center gap-2 transition-all disabled:opacity-70"
           >
             {isGenerating ? (
               <>
                 <Loader2 className="w-5 h-5 animate-spin" />
                 Styling...
               </>
             ) : (
               <>
                 <Sparkles className="w-5 h-5" />
                 Get Recommendation
               </>
             )}
           </button>
        </div>
      ) : (
        <div className="flex flex-col h-full">
           <div className="flex-1 overflow-y-auto mb-6">
              <div className="bg-gradient-to-br from-indigo-900/40 to-pink-900/20 border border-white/10 p-6 rounded-2xl mb-6">
                <h3 className="text-2xl font-semibold text-white mb-2">{recommendation.outfitName}</h3>
                <p className="text-indigo-200 text-sm italic border-l-2 border-pink-500 pl-3">
                  "{recommendation.reasoning}"
                </p>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                 {recommendedItems.map(item => (
                   <div key={item.id} className="bg-gray-800 rounded-xl overflow-hidden border border-gray-700">
                      <div className="aspect-square bg-black relative">
                         <img src={item.imageUrl} alt={item.description} className="w-full h-full object-cover" />
                         <div className="absolute top-2 right-2 bg-black/60 backdrop-blur px-2 py-1 rounded text-[10px] text-white">
                           {item.category}
                         </div>
                      </div>
                      <div className="p-3">
                        <p className="text-sm font-medium text-white truncate">{item.description}</p>
                        <div className="flex items-center gap-1 mt-1 text-xs text-gray-500">
                          <Activity className="w-3 h-3 text-pink-400" />
                          <span>Score: {normalizeWearScore(item.wearScore)}</span>
                        </div>
                      </div>
                   </div>
                 ))}
              </div>
           </div>

           <div className="border-t border-gray-800 pt-4 flex gap-3 mt-auto">
             <button 
               onClick={() => setRecommendation(null)}
               className="flex-1 py-3 bg-gray-800 hover:bg-gray-700 text-white rounded-xl font-medium"
             >
               Back
             </button>
             <button 
               onClick={handleConfirmWear}
               className="flex-[2] py-3 bg-green-600 hover:bg-green-700 text-white rounded-xl font-bold shadow-lg shadow-green-900/20 flex items-center justify-center gap-2"
             >
               <Shirt className="w-5 h-5" />
               Wear This Outfit
               <ArrowRight className="w-4 h-4" />
             </button>
           </div>
        </div>
      )}
    </div>
  );
};