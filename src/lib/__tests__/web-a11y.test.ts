import { Platform } from 'react-native';

import { pageTitle } from '@/lib/page-title';
import { pressOnSpace } from '@/lib/press-on-space';

type Keys = { onKeyDown: (e: { key: string; preventDefault: () => void }) => void };

describe('pressOnSpace', () => {
  afterEach(() => jest.restoreAllMocks());

  it('presses on Space only, and keeps the page from scrolling', () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const press = jest.fn();
    const preventDefault = jest.fn();
    const { onKeyDown } = pressOnSpace(press) as Keys;
    onKeyDown({ key: 'Enter', preventDefault }); // react-native-web presses on Enter itself
    onKeyDown({ key: 'Tab', preventDefault });
    expect(press).not.toHaveBeenCalled();
    onKeyDown({ key: ' ', preventDefault });
    expect(press).toHaveBeenCalledTimes(1);
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });

  it('adds nothing on phones', () => {
    expect(pressOnSpace(jest.fn())).toBeNull();
  });
});

it.each([
  ['/', 'Live · GameTime'],
  ['/settings/blocked', 'Blocked accounts · GameTime'],
  ['/u/nova', '@nova · GameTime'],
  ['/game/ringward/watch', 'Game · GameTime'],
  ['/nowhere', 'GameTime'],
])('titles %s', (path, title) => {
  expect(pageTitle(path)).toBe(title);
});
