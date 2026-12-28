// @ts-ignore
import heic2any from 'heic2any';

/**
 * Converts HEIC images if needed and resizes/compresses to JPEG base64 data URL.
 */
export async function convertAndCompressImage(
  file: Blob | File,
  maxWidth: number = 1024,
  quality: number = 0.82,
): Promise<string> {
  let workingBlob: Blob | File = file;

  const fileName = (file as File).name?.toLowerCase() ?? '';
  if (fileName.endsWith('.heic') || file.type === 'image/heic') {
    const converted = await heic2any({
      blob: file,
      toType: 'image/jpeg',
      quality,
    });
    workingBlob = Array.isArray(converted) ? converted[0] : converted;
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        let width = img.naturalWidth;
        let height = img.naturalHeight;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not get canvas context.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('Failed to load image for compression.'));
      img.src = event.target?.result as string;
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(workingBlob);
  });
}
