import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import { AVATAR_SIZE } from './edit-api';

export type PickedAvatar = { jpeg: ArrayBuffer; previewUri: string };

/** The largest centred square in a `width` × `height` image. */
export function centreSquare(width: number, height: number) {
  const side = Math.min(width, height);
  return {
    originX: Math.floor((width - side) / 2),
    originY: Math.floor((height - side) / 2),
    width: side,
    height: side,
  };
}

/** Base64 to bytes, with the runtime's `atob` (Hermes and browsers both have it). */
export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/**
 * Picks a photo from the library and makes it a square `AVATAR_SIZE` JPEG (wireframe P3). iOS and
 * Android let the person crop it square in the picker; the web picker can't crop, so there (and
 * whenever the crop isn't square) the centre square is used. Resolves to null if they cancel.
 */
export async function pickAvatar(): Promise<PickedAvatar | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 1,
  });
  if (result.canceled || !result.assets?.[0]) return null;
  const asset = result.assets[0];

  const context = ImageManipulator.manipulate(asset.uri);
  if (asset.width !== asset.height && asset.width > 0 && asset.height > 0) {
    context.crop(centreSquare(asset.width, asset.height));
  }
  context.resize({ width: AVATAR_SIZE, height: AVATAR_SIZE });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.85, base64: true });
  if (!saved.base64) throw new Error('The photo could not be read.');
  return { jpeg: base64ToArrayBuffer(saved.base64), previewUri: saved.uri };
}
