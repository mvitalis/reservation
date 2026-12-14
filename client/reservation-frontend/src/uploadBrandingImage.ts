import { supabase } from './supabaseClient';

export async function uploadBrandingImage(
  file: File,
  userId: string,
  kind: 'logo' | 'header'
): Promise<string> {
  const validTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'];
  if (!validTypes.includes(file.type)) {
    throw new Error('Please upload a JPG, PNG, WebP, or SVG image.');
  }

  const maxSizeBytes = 2 * 1024 * 1024; // 2 MB
  if (file.size > maxSizeBytes) {
    throw new Error('Image size must be 2 MB or less.');
  }

  const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
  const filePath = `${userId}/${kind}-${Date.now()}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from('business-branding')
    .upload(filePath, file, {
      cacheControl: '3600',
      upsert: true,
    });

  if (uploadError) {
    throw new Error(uploadError.message);
  }

  const { data } = supabase.storage
    .from('business-branding')
    .getPublicUrl(filePath);

  return data.publicUrl;
}