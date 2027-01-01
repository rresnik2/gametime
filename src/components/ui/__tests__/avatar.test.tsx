import { fireEvent, render, screen } from '@testing-library/react-native';

import { Avatar } from '../avatar';

describe('Avatar', () => {
  it('falls back to the initial when the picture does not load, and tries a new picture', async () => {
    const { rerender } = await render(<Avatar username="nova" uri="https://example.com/old.jpg" />);
    expect(screen.queryByText('N')).toBeNull();
    await fireEvent(screen.getByLabelText("nova's avatar"), 'error', { nativeEvent: { error: 'gone' } });
    expect(screen.getByText('N')).toBeOnTheScreen();
    await rerender(<Avatar username="nova" uri="https://example.com/new.jpg" />);
    expect(screen.queryByText('N')).toBeNull();
  });
});
