import { fireEvent, render, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { SwitchRow } from '@/components/ui/switch-row.web';

const row = (disabled: boolean, onChange: (value: boolean) => void) => (
  <SwitchRow label="Hide links" value={false} disabled={disabled} onChange={onChange}>
    <AppText>Hide links</AppText>
  </SwitchRow>
);
const space = { key: ' ', preventDefault: () => {} };

beforeEach(() => jest.replaceProperty(Platform, 'OS', 'web'));
afterEach(() => jest.restoreAllMocks());

it('is one switch that a press or Space flips', async () => {
  const onChange = jest.fn();
  await render(row(false, onChange));
  const control = screen.getByRole('switch', { name: 'Hide links' });
  expect(control).not.toBeChecked();
  await fireEvent.press(control);
  await fireEvent(control, 'keyDown', space);
  expect(onChange.mock.calls).toEqual([[true], [true]]);
});

it('stays put while saving', async () => {
  const onChange = jest.fn();
  await render(row(true, onChange));
  await fireEvent(screen.getByRole('switch', { name: 'Hide links' }), 'keyDown', space);
  expect(onChange).not.toHaveBeenCalled();
});
