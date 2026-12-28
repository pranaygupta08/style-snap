import React, { useState, useRef, useEffect } from 'react';
import { Camera, Upload, Loader2, CheckCircle, Shirt, Sparkles, Scissors, X, Plus, Tag as TagIcon, ShoppingBag, Folder, Wand2, RotateCcw } from 'lucide-react';
import { GoogleGenAI, Type } from '@google/genai';
// @ts-ignore
import heic2any from 'heic2any';
import { ClothingCategory, ClothingItem, AnalysisResult, Collection } from '../types';

interface CameraCaptureProps {
  onAddItem: (item: ClothingItem, collectionId?: string) => Promise<void> | void;
  collections: Collection[];
  brands: string[];
  onAddBrand: (brand: string) => void;
}

// Helper to resize images to prevent API payload limits on mobile
const resizeAndCompressImage = (file: Blob | File, maxWidth = 1024, quality = 0.8): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        // Resize logic
        if (width > maxWidth) {
          height = (height * maxWidth) / width;
          width = maxWidth;
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error("Could not get canvas context"));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        // Compress to JPEG
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = (err) => reject(err);
    };
    reader.onerror = (err) => reject(err);
  });
};

export const CameraCapture: React.FC<CameraCaptureProps> = ({ onAddItem, collections, brands, onAddBrand }) => {
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  
  // Image State
  const [processedImage, setProcessedImage] = useState<string | null>(null);
  const [originalExtractedImage, setOriginalExtractedImage] = useState<string | null>(null); // For undo functionality
  
  // Loading States
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isConverting, setIsConverting] = useState(false); // Used for HEIC & Compression
  const [isSaving, setIsSaving] = useState(false);
  const [isEditingImage, setIsEditingImage] = useState(false);

  // Data State
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [editableTags, setEditableTags] = useState<string[]>([]);
  const [newTagInput, setNewTagInput] = useState('');
  
  // Magic Edit State
  const [editPrompt, setEditPrompt] = useState('');

  // Brand State
  const [brandInput, setBrandInput] = useState('');
  const [showBrandSuggestions, setShowBrandSuggestions] = useState(false);

  // Collection State
  const [selectedCollectionId, setSelectedCollectionId] = useState<string>('');
  
  // Separate refs for Camera and Gallery inputs
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  // Set default collection when collections load or change
  useEffect(() => {
    if (collections.length > 0 && !selectedCollectionId) {
      setSelectedCollectionId(collections[0].id);
    }
  }, [collections, selectedCollectionId]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      let file: Blob | File = e.target.files[0];
      
      // Reset states
      setAnalysis(null);
      setProcessedImage(null);
      setOriginalExtractedImage(null);
      setEditableTags([]);
      setBrandInput('');
      setEditPrompt('');
      setIsConverting(true);

      try {
        // 1. Check for HEIC and convert if needed
        // @ts-ignore
        if (file.name?.toLowerCase().endsWith('.heic') || file.type === 'image/heic') {
          try {
            const result = await heic2any({
              blob: file,
              toType: 'image/jpeg',
              quality: 0.8
            });
            // heic2any can return an array if multiple images are in the HEIC, take the first
            file = Array.isArray(result) ? result[0] : result;
          } catch (error) {
            console.error("HEIC conversion failed", error);
            alert("Could not process HEIC file. Please try another format.");
            setIsConverting(false);
            return;
          }
        }

        // 2. Resize and Compress (Critical for Mobile)
        // This converts the File/Blob to a optimized Base64 string
        const optimizedBase64 = await resizeAndCompressImage(file);
        setImagePreview(optimizedBase64);

      } catch (error) {
        console.error("Image processing error", error);
        alert("Failed to process image. Please try again.");
      } finally {
        setIsConverting(false);
      }
    }
  };

  const analyzeImage = async () => {
    if (!imagePreview) return;
    
    setIsAnalyzing(true);
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      const base64Data = imagePreview.split(',')[1];

      // Parallel Execution: 
      // 1. Text Model for Metadata (JSON)
      // 2. Image Model for Background Removal (Generative Editing)
      
      const metadataPromise = ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: {
          parts: [
            { inlineData: { mimeType: 'image/jpeg', data: base64Data } },
            { text: "Analyze this clothing item. Identify the category (Top, Bottom, Shoes, Outerwear, Accessory), primary color, a short description, and 3 fashion style tags." }
          ]
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              category: { type: Type.STRING, enum: Object.values(ClothingCategory) },
              color: { type: Type.STRING },
              description: { type: Type.STRING },
              tags: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['category', 'color', 'description', 'tags']
          }
        }
      });

      const imageExtractionPromise = ai.models.generateContent({
        model: 'gemini-2.5-flash-image',
        contents: {
          parts: [
            { inlineData: { mimeType: 'image/jpeg', data: base64Data } },
            { text: "Edit this image to remove the background and the person wearing the item. Keep the clothing item looking 3D and volumetric, as if it is still being worn (ghost mannequin effect). Preserve natural folds, shadows, and lighting. Do not flatten the item. Place it on a solid white background." }
          ]
        }
      });

      const [metadataResponse, imageExtractionResponse] = await Promise.all([metadataPromise, imageExtractionPromise]);

      // Process Metadata
      if (metadataResponse.text) {
        const result = JSON.parse(metadataResponse.text) as AnalysisResult;
        setAnalysis(result);
        setEditableTags(result.tags);
      }

      // Process Extracted Image
      let extractedImageUrl: string | null = null;
      if (imageExtractionResponse.candidates?.[0]?.content?.parts) {
        for (const part of imageExtractionResponse.candidates[0].content.parts) {
          if (part.inlineData) {
             extractedImageUrl = `data:${part.inlineData.mimeType || 'image/png'};base64,${part.inlineData.data}`;
             break;
          }
        }
      }

      if (extractedImageUrl) {
        setProcessedImage(extractedImageUrl);
        setOriginalExtractedImage(extractedImageUrl);
      } else {
        // Fallback to original if extraction failed
        setProcessedImage(imagePreview);
        setOriginalExtractedImage(imagePreview);
      }

    } catch (error) {
      console.error("Analysis failed", error);
      alert("Failed to analyze image. Please ensure you have a stable internet connection and try again.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleEditImage = async () => {
    if (!processedImage || !editPrompt.trim()) return;

    setIsEditingImage(true);
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      const base64Data = processedImage.split(',')[1];
      
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash-image',
        contents: {
          parts: [
            { inlineData: { mimeType: 'image/png', data: base64Data } },
            { text: `Edit this clothing image based on the following instruction: "${editPrompt}". IMPORTANT: Maintain the 3D, volumetric, ghost mannequin effect. Do not flatten the image. Keep a white background.` }
          ]
        }
      });

      let editedImageUrl: string | null = null;
      if (response.candidates?.[0]?.content?.parts) {
        for (const part of response.candidates[0].content.parts) {
          if (part.inlineData) {
            editedImageUrl = `data:${part.inlineData.mimeType || 'image/png'};base64,${part.inlineData.data}`;
            break;
          }
        }
      }

      if (editedImageUrl) {
        setProcessedImage(editedImageUrl);
        setEditPrompt(''); // Clear prompt on success
      } else {
        alert("Could not generate edits. Please try a different prompt.");
      }

    } catch (error) {
      console.error("Image edit failed", error);
      alert("Failed to edit image.");
    } finally {
      setIsEditingImage(false);
    }
  };

  const handleResetImage = () => {
    if (originalExtractedImage) {
      setProcessedImage(originalExtractedImage);
    }
  };

  const handleAddTag = () => {
    if (newTagInput.trim()) {
      setEditableTags([...editableTags, newTagInput.trim()]);
      setNewTagInput('');
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setEditableTags(editableTags.filter(tag => tag !== tagToRemove));
  };

  // Brand Suggestions Filtering
  const filteredBrands = brands.filter(b => 
    b.toLowerCase().includes(brandInput.toLowerCase()) && 
    b.toLowerCase() !== brandInput.toLowerCase()
  );

  const saveItem = async () => {
    if (!processedImage || !analysis) return;
    setIsSaving(true);

    if (brandInput.trim()) {
      onAddBrand(brandInput.trim());
    }

    try {
      const newItem: ClothingItem = {
        id: crypto.randomUUID(),
        imageUrl: processedImage, // This is Base64 initially, App.tsx will handle upload if needed
        category: analysis.category as ClothingCategory,
        color: analysis.color,
        brand: brandInput.trim() || undefined,
        description: analysis.description,
        tags: editableTags, 
        dateAdded: Date.now(),
        wearScore: 100, // Initial Score (Brand New)
        lastWornDate: undefined
      };
      
      await onAddItem(newItem, selectedCollectionId || undefined);
      
      // Reset
      setImagePreview(null);
      setProcessedImage(null);
      setOriginalExtractedImage(null);
      setAnalysis(null);
      setEditableTags([]);
      setBrandInput('');
      setEditPrompt('');
    } catch(e) {
      console.error(e);
      alert("Error saving item");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="flex flex-col h-full p-6 pb-32 bg-gray-900 overflow-y-auto scrollbar-hide">
      <h2 className="text-2xl text-white font-light mb-6">Add New Item</h2>

      {!imagePreview ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-6 border-2 border-dashed border-gray-700 rounded-xl bg-gray-800/50 p-8 relative min-h-[50vh]">
           {isConverting && (
             <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex flex-col items-center justify-center z-20 rounded-xl">
                <Loader2 className="w-10 h-10 text-pink-500 animate-spin mb-2" />
                <p className="text-white font-light">Optimizing Image...</p>
             </div>
           )}

           <div className="w-20 h-20 bg-gray-700 rounded-full flex items-center justify-center">
             <Camera className="w-10 h-10 text-gray-400" />
           </div>
           <div className="text-center">
             <p className="text-gray-300 font-medium mb-2">Capture your clothing</p>
             <p className="text-gray-500 text-sm">Supports JPG, PNG, HEIC</p>
           </div>
           
           {/* Camera Input - Forces Camera usage on mobile */}
           <input 
             type="file" 
             ref={cameraInputRef}
             accept="image/*" 
             capture="environment"
             onChange={handleFileChange} 
             className="hidden"
           />

           {/* Gallery Input - Allows file picking/gallery on mobile */}
           <input 
             type="file" 
             ref={galleryInputRef}
             accept="image/*,.heic,.HEIC" 
             onChange={handleFileChange} 
             className="hidden"
           />
           
           <div className="flex flex-col gap-3 w-full max-w-xs">
              <button 
                onClick={() => cameraInputRef.current?.click()}
                className="w-full py-3 bg-pink-600 text-white rounded-lg font-medium hover:bg-pink-700 transition-colors flex items-center justify-center gap-2"
              >
                <Camera className="w-5 h-5" />
                Take Photo
              </button>
              
              <button 
                onClick={() => galleryInputRef.current?.click()}
                className="w-full py-3 bg-gray-700 text-white rounded-lg font-medium hover:bg-gray-600 transition-colors flex items-center justify-center gap-2"
              >
                <Upload className="w-5 h-5" />
                Upload from Gallery
              </button>
           </div>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {/* Image Preview Area */}
          <div className="relative w-full aspect-square bg-white rounded-xl overflow-hidden border border-gray-700 shadow-2xl group">
             {/* Show Processed Image if available, else Original */}
            <img 
              src={processedImage || imagePreview} 
              alt="Preview" 
              className="w-full h-full object-contain transition-all duration-500" 
            />
            
            {!analysis && !isAnalyzing && (
              <button 
                onClick={() => setImagePreview(null)}
                className="absolute top-4 right-4 bg-black/50 p-2 rounded-full text-white hover:bg-black/80 backdrop-blur-sm z-10"
              >
                <X className="w-5 h-5" />
              </button>
            )}

            {isAnalyzing && (
              <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex flex-col items-center justify-center z-20">
                 <Loader2 className="w-12 h-12 text-pink-500 animate-spin mb-4" />
                 <p className="text-white font-light animate-pulse">Extracting Clothing & Removing Background...</p>
              </div>
            )}

            {isEditingImage && (
              <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex flex-col items-center justify-center z-20">
                 <Wand2 className="w-12 h-12 text-pink-500 animate-pulse mb-4" />
                 <p className="text-white font-light animate-pulse">Applying Magic Edits...</p>
              </div>
            )}
            
            {processedImage && analysis && !isEditingImage && (
               <div className="absolute bottom-4 right-4 bg-indigo-600/90 text-white px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1 backdrop-blur shadow-lg">
                 <Sparkles className="w-3 h-3" /> AI Extracted
               </div>
            )}
          </div>

          {/* Action Area */}
          {!analysis ? (
            <button 
              onClick={analyzeImage}
              disabled={isAnalyzing}
              className="w-full py-4 bg-indigo-600 hover:bg-indigo-700 disabled:bg-gray-700 text-white rounded-xl font-semibold text-lg shadow-lg shadow-indigo-900/30 flex items-center justify-center gap-3 transition-all"
            >
              <Scissors className="w-6 h-6" />
              Extract & Analyze
            </button>
          ) : (
            <div className="bg-gray-800 rounded-xl p-6 border border-gray-700 animate-in fade-in slide-in-from-bottom-4">
              <div className="flex items-center gap-2 mb-4 text-green-400">
                <CheckCircle className="w-5 h-5" />
                <span className="font-medium">Analysis Complete</span>
              </div>
              
              {/* --- AI MAGIC EDITOR SECTION --- */}
              <div className="bg-gray-900/50 p-4 rounded-xl border border-gray-700/50 mb-6">
                 <div className="flex items-center justify-between mb-3">
                   <h3 className="text-white text-sm font-medium flex items-center gap-2">
                     <Wand2 className="w-4 h-4 text-pink-500" />
                     AI Magic Editor
                   </h3>
                   {processedImage !== originalExtractedImage && (
                     <button 
                        onClick={handleResetImage}
                        className="text-[10px] text-gray-400 hover:text-white flex items-center gap-1 bg-gray-800 px-2 py-1 rounded-full transition-colors"
                        title="Revert to original extraction"
                     >
                        <RotateCcw className="w-3 h-3" /> Reset Image
                     </button>
                   )}
                 </div>
                 
                 <div className="flex gap-2">
                   <input 
                     type="text" 
                     value={editPrompt}
                     onChange={(e) => setEditPrompt(e.target.value)}
                     onKeyDown={(e) => e.key === 'Enter' && handleEditImage()}
                     placeholder='e.g. "Make it brighter", "Change to red"...'
                     className="flex-1 bg-gray-800 border border-gray-600 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-pink-500 placeholder:text-gray-500"
                   />
                   <button 
                     onClick={handleEditImage}
                     disabled={!editPrompt.trim() || isEditingImage}
                     className="bg-indigo-600 hover:bg-indigo-500 text-white p-2 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                     title="Apply Edit"
                   >
                     {isEditingImage ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                   </button>
                 </div>
              </div>

              <div className="space-y-5 mb-6">
                <div className="flex justify-between items-start">
                   <div>
                      <span className="text-gray-500 text-xs uppercase tracking-wider block mb-1">Category</span>
                      <p className="text-white font-medium">{analysis.category}</p>
                   </div>
                   <div className="text-right">
                      <span className="text-gray-500 text-xs uppercase tracking-wider block mb-1">Color</span>
                      <div className="flex items-center justify-end gap-2">
                        <div className="w-4 h-4 rounded-full border border-gray-500" style={{ backgroundColor: analysis.color.toLowerCase() }}></div>
                        <p className="text-white text-sm">{analysis.color}</p>
                      </div>
                   </div>
                </div>
                
                <div>
                  <span className="text-gray-500 text-xs uppercase tracking-wider block mb-1">Description</span>
                  <p className="text-gray-300 text-sm leading-snug">{analysis.description}</p>
                </div>

                {/* Collection Selector */}
                <div className="relative">
                  <span className="text-gray-500 text-xs uppercase tracking-wider block mb-1">Save to Collection</span>
                  <div className="relative">
                     <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">
                       <Folder className="w-4 h-4" />
                     </div>
                     <select
                       value={selectedCollectionId}
                       onChange={(e) => setSelectedCollectionId(e.target.value)}
                       className="w-full bg-gray-900 border border-gray-700 rounded-lg py-2 pl-9 pr-4 text-sm text-white focus:outline-none focus:border-pink-500 appearance-none"
                     >
                       {collections.length === 0 ? (
                         <option value="">No collections found (Saving to All Items)</option>
                       ) : (
                         collections.map(col => (
                           <option key={col.id} value={col.id}>{col.name}</option>
                         ))
                       )}
                     </select>
                     {collections.length > 0 && (
                        <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none border-l border-gray-700 pl-2">
                           <div className="w-0 h-0 border-l-[4px] border-l-transparent border-r-[4px] border-r-transparent border-t-[4px] border-t-gray-500"></div>
                        </div>
                     )}
                  </div>
                </div>

                {/* Brand Input Field */}
                <div className="relative">
                  <span className="text-gray-500 text-xs uppercase tracking-wider block mb-1">Brand</span>
                  <div className="relative">
                    <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">
                      <ShoppingBag className="w-4 h-4" />
                    </div>
                    <input 
                      type="text" 
                      value={brandInput}
                      onChange={(e) => {
                        setBrandInput(e.target.value);
                        setShowBrandSuggestions(true);
                      }}
                      onFocus={() => setShowBrandSuggestions(true)}
                      onBlur={() => setTimeout(() => setShowBrandSuggestions(false), 200)}
                      placeholder="e.g. Zara, Nike..."
                      className="w-full bg-gray-900 border border-gray-700 rounded-lg py-2 pl-9 pr-4 text-sm text-white focus:outline-none focus:border-pink-500"
                    />
                    {/* Autocomplete Suggestions */}
                    {showBrandSuggestions && brandInput && filteredBrands.length > 0 && (
                      <div className="absolute top-full left-0 right-0 mt-1 bg-gray-800 border border-gray-700 rounded-lg shadow-xl z-30 max-h-40 overflow-y-auto">
                        {filteredBrands.map(brand => (
                          <button
                            key={brand}
                            onClick={() => {
                              setBrandInput(brand);
                              setShowBrandSuggestions(false);
                            }}
                            className="w-full text-left px-4 py-2 text-sm text-gray-300 hover:bg-gray-700 hover:text-white transition-colors"
                          >
                            {brand}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Tag Editor */}
                <div>
                  <span className="text-gray-500 text-xs uppercase tracking-wider block mb-2">Labels (Tags)</span>
                  <div className="flex flex-wrap gap-2 mb-3">
                    {editableTags.map(tag => (
                      <div key={tag} className="flex items-center gap-1 px-2 py-1 bg-gray-700 text-gray-200 text-sm rounded-md border border-gray-600">
                        <span>#{tag}</span>
                        <button onClick={() => handleRemoveTag(tag)} className="hover:text-red-400 transition-colors">
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input 
                      type="text" 
                      value={newTagInput}
                      onChange={(e) => setNewTagInput(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleAddTag()}
                      placeholder="Add label..."
                      className="flex-1 bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-pink-500"
                    />
                    <button 
                      onClick={handleAddTag}
                      className="bg-gray-700 hover:bg-gray-600 text-white p-2 rounded-lg transition-colors"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex gap-3 pt-4 border-t border-gray-700">
                 <button 
                   onClick={() => { setAnalysis(null); setProcessedImage(null); setOriginalExtractedImage(null); }}
                   className="flex-1 py-3 bg-gray-700 hover:bg-gray-600 text-white rounded-lg font-medium text-sm"
                   disabled={isSaving}
                 >
                   Retake
                 </button>
                 <button 
                   onClick={saveItem}
                   disabled={isSaving}
                   className="flex-[2] py-3 bg-pink-600 hover:bg-pink-700 text-white rounded-lg font-medium flex items-center justify-center gap-2 shadow-lg shadow-pink-900/20 disabled:opacity-70 disabled:cursor-wait"
                 >
                   {isSaving ? (
                     <>
                        <Loader2 className="w-5 h-5 animate-spin" />
                        Saving...
                     </>
                   ) : (
                     <>
                        <Shirt className="w-5 h-5" />
                        Save to Wardrobe
                     </>
                   )}
                 </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};