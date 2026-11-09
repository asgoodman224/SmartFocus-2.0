import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import type { ScreenshotImage } from '@/types/models';

/** The AI reads images at up to this many pixels on the long edge; larger only costs upload time. */
const MAX_LONG_EDGE = 1568;
export const MAX_SCREENSHOTS = 4;

/**
 * Lets the user pick Screen Time screenshots and returns them as compressed
 * JPEGs ready to upload, or null if they cancelled.
 */
export async function pickScreenshots(): Promise<ScreenshotImage[] | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: true,
    selectionLimit: MAX_SCREENSHOTS,
    quality: 1,
  });
  if (result.canceled || result.assets.length === 0) return null;

  return Promise.all(
    result.assets.slice(0, MAX_SCREENSHOTS).map(async (asset) => {
      const context = ImageManipulator.manipulate(asset.uri);
      const tall = asset.height >= asset.width;
      if (Math.max(asset.width, asset.height) > MAX_LONG_EDGE) {
        context.resize(tall ? { height: MAX_LONG_EDGE } : { width: MAX_LONG_EDGE });
      }
      const image = await context.renderAsync();
      const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.85, base64: true });
      if (!saved.base64) throw new Error('Could not read that image.');
      return { mediaType: 'image/jpeg' as const, data: saved.base64 };
    }),
  );
}
