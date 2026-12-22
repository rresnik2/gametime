import type { StreamOrientation } from './api';

/**
 * The in-app OBS guide (P3-APP-02), from `docs/obs-setup.md` → "In-app guide copy". Values marked
 * ⛔ D1 there (bitrate, maximum length) are the drafts until the IVS spike confirms them; change
 * them here and in that file together.
 */
export const OBS_BITRATE_KBPS = 2500;
export const OBS_FPS = 30;

export const SIZES: Record<StreamOrientation, { canvas: string; output: string }> = {
  landscape: { canvas: '1920x1080', output: '1280x720' },
  portrait: { canvas: '1080x1920', output: '720x1280' },
};

export const GUIDE_TITLE = 'Connect OBS';
export const GUIDE_INTRO = 'You stream from a computer with OBS. Set it up once, then every stream is one click.';
export const ORDER_LINE =
  "Go Live here first, then OBS. Keep this screen open and click Start Streaming in OBS only after you've tapped Go Live.";
export const KEY_WARNING = "This key lets anyone stream as you. Don't share it or show it on stream. If it leaks, reset it.";
export const RESET_QUESTION = "Reset your stream key? Your old key stops working. You'll need to paste the new one into OBS.";
export const CAPS_LINE = 'Streams are sent at up to 720p.';

export type GuideStep = { title: string; body: string; note?: string };

/** The seven steps, with the canvas size for the orientation picked in setup (decision 011). */
export function obsGuideSteps(options: {
  orientation: StreamOrientation;
  gameName: string;
  isOriginalGame: boolean;
}): GuideStep[] {
  const { canvas, output } = SIZES[options.orientation];
  return [
    { title: 'Get OBS.', body: 'Download OBS Studio from obsproject.com and install it. Skip the setup wizard.' },
    {
      title: 'Set the size.',
      body: `In OBS, open Settings → Video. Set Base (Canvas) to ${canvas} and Output (Scaled) to ${output}. Set FPS to ${OBS_FPS}.`,
    },
    {
      title: 'Set the quality.',
      body: `Settings → Output → Output Mode: Advanced. Set Rate Control to CBR, Bitrate to ${OBS_BITRATE_KBPS} Kbps and Keyframe Interval to 2.`,
    },
    {
      title: 'Paste your server and key.',
      body: 'Settings → Stream. Choose Service: Custom. Paste the Server and Stream Key from this screen. Click OK.',
    },
    {
      title: 'Add your game.',
      body: 'In Sources, click + and choose Window Capture. Pick the window your game is in.',
      note: options.isOriginalGame
        ? `Playing ${options.gameName}? Use a tall browser window. Press G to see what fits on a phone.`
        : undefined,
    },
    {
      title: 'Go live.',
      body: 'With this screen open, click Start Streaming in OBS. This screen turns into your dashboard in a few seconds.',
      note: 'Already streaming from OBS before you got here? Click Stop Streaming, wait 10 seconds, then Start Streaming again.',
    },
    { title: "When you're done,", body: 'tap End stream here and click Stop Streaming in OBS.' },
  ];
}
