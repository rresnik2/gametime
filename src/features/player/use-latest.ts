import { useLayoutEffect, useRef } from 'react';

/**
 * A ref that always holds the latest value, for event listeners that are attached once.
 * Updated in a layout effect, not during render, as the React Compiler requires.
 */
export function useLatest<T>(value: T) {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}
