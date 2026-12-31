import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  cleanup,
} from '@testing-library/react';
import { afterEach, it, expect, vi } from 'vitest';
import { Moderation } from '../components/Moderation';
import { reports, resolveReport, changeStatus } from '../lib/api';
vi.mock('../lib/api', () => ({
  reports: vi.fn(),
  members: vi.fn(),
  resolveReport: vi.fn(),
  changeStatus: vi.fn(),
}));
const flag = {
  auction: 'abc',
  id: 'flag',
  sender: 'sender',
  name: 'Test member',
  sentAt: new Date().toISOString(),
  text: 'Flagged text',
  suspended: false,
  protectedAccount: false,
};
function show() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <Moderation uid="admin" />
    </QueryClientProvider>,
  );
}
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});
it('reviews a message without suspending its author', async () => {
  vi.mocked(reports).mockResolvedValueOnce([flag]).mockResolvedValue([]);
  vi.mocked(resolveReport).mockResolvedValue({ message: 'Report reviewed' });
  show();
  fireEvent.click(await screen.findByText('Mark reviewed'));
  expect(
    await screen.findByText('No messages awaiting review.'),
  ).toBeInTheDocument();
  expect(resolveReport).toHaveBeenCalledWith('abc', 'flag');
  expect(changeStatus).not.toHaveBeenCalled();
});
it('requires confirmation and targets only the reported sender', async () => {
  vi.mocked(reports).mockResolvedValue([flag]);
  vi.spyOn(window, 'confirm')
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  show();
  const button = await screen.findByText('Suspend access');
  fireEvent.click(button);
  expect(changeStatus).not.toHaveBeenCalled();
  fireEvent.click(button);
  await waitFor(() =>
    expect(changeStatus).toHaveBeenCalledWith('sender', true),
  );
});
