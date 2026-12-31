import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { ExchangeChat } from '../components/ExchangeChat';
import { chat } from '../lib/api';
vi.mock('../lib/api', () => ({ chat: vi.fn() }));
it('opens a private thread and sends a trimmed pickup message', async () => {
  const client = new QueryClient();
  vi.mocked(chat).mockResolvedValue([]);
  const view = render(
    <QueryClientProvider client={client}>
      <ExchangeChat uid="buyer" id="auction" party="seller" unread={false} />
    </QueryClientProvider>,
  );
  expect(chat).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Message seller'));
  await screen.findByText('Start a conversation about pickup.');
  const input = screen.getByLabelText('Message to seller');
  fireEvent.change(input, { target: { value: '  Meet near the library? ' } });
  fireEvent.click(screen.getByText('Send'));
  await waitFor(() =>
    expect(chat).toHaveBeenCalledWith(
      'auction',
      expect.objectContaining({
        action: 'send',
        text: 'Meet near the library?',
      }),
    ),
  );
  await waitFor(() => expect(input).toHaveValue(''));
  view.unmount();
  client.clear();
});
