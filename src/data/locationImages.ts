import { supabaseClient } from './supabaseClient';

const MAX_SOURCE_SIZE = 10 * 1024 * 1024;
const MAX_STORED_SIZE = 192 * 1024;
const MAX_IMAGE_DIMENSION = 1280;

async function compressLocationImage(file: File): Promise<Blob> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Choose a JPG, PNG, or WebP image.');
  }
  if (file.size > MAX_SOURCE_SIZE) {
    throw new Error('Choose an image smaller than 10 MB.');
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('The selected image could not be opened.');
  }

  const initialScale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  try {
    for (let scale = initialScale; scale >= initialScale * 0.35; scale *= 0.75) {
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Could not prepare the selected image.');
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      for (const quality of [0.82, 0.68, 0.54]) {
        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (result) => result ? resolve(result) : reject(new Error('Could not compress the selected image.')),
            'image/jpeg',
            quality,
          );
        });
        if (blob.size <= MAX_STORED_SIZE) return blob;
      }
    }
  } finally {
    bitmap.close();
  }

  throw new Error('This image could not be compressed enough. Choose a smaller image.');
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read the selected image.'));
    };
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(blob);
  });
}

export async function saveLocationImage(locationId: string, file: File): Promise<string> {
  const image = await compressLocationImage(file);
  if (!supabaseClient) return readAsDataUrl(image);

  const { data, error } = await supabaseClient.auth.getSession();
  if (error) throw error;
  if (!data.session) return readAsDataUrl(image);
  if (data.session.user.app_metadata.dispatch_role !== 'dispatcher') {
    throw new Error('Only dispatcher accounts can upload location images.');
  }

  const imagePath = `locations/${locationId}/site.jpg`;
  const { error: uploadError } = await supabaseClient.storage
    .from('location-images')
    .upload(imagePath, image, { contentType: 'image/jpeg', upsert: true });
  if (uploadError) {
    throw new Error(`Could not upload the location image. Check the location-images storage migration: ${uploadError.message}`);
  }

  const { data: publicUrl } = supabaseClient.storage.from('location-images').getPublicUrl(imagePath);
  return `${publicUrl.publicUrl}?v=${Date.now()}`;
}

export async function removeLocationImage(locationId: string, imageUrl: string | null): Promise<void> {
  if (!imageUrl?.includes('/storage/v1/object/public/location-images/') || !supabaseClient) return;

  const { data, error } = await supabaseClient.auth.getSession();
  if (error) throw error;
  if (!data.session) return;
  if (data.session.user.app_metadata.dispatch_role !== 'dispatcher') {
    throw new Error('Only dispatcher accounts can remove location images.');
  }

  const { error: removeError } = await supabaseClient.storage
    .from('location-images')
    .remove([`locations/${locationId}/site.jpg`]);
  if (removeError) throw removeError;
}
