import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import EmojiPicker from './EmojiPicker';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

const open = async (props = {}) => {
  const onPick = vi.fn();
  render(<EmojiPicker onPick={onPick} onClose={() => {}} {...props} />);
  await screen.findByRole('tab', { name: 'Smileys & emotion' });
  await waitFor(() => expect(screen.getAllByRole('button', { name: /grinning face/i }).length).toBeGreaterThan(0), { timeout: 8000 });
  return onPick;
};

describe('the emoji picker', () => {
  it('has every standard emoji, split across the usual categories (smileys, people, animals, food, travel, activities, objects, symbols, flags)', async () => {
    await open();
    let total = 0;
    for (const name of ['Smileys & emotion', 'People & body', 'Animals & nature', 'Food & drink', 'Travel & places', 'Activities', 'Objects', 'Symbols', 'Flags']) {
      await userEvent.click(screen.getByRole('tab', { name }));
      const count = screen.getAllByRole('button').filter((b) => b.className.includes('hr-chat-emoji-btn')).length;
      expect(count, name).toBeGreaterThan(50);
      total += count;
    }
    expect(total).toBeGreaterThan(1800); // all ~1,900 emoji, not a handful
  });

  it('picks an emoji and remembers it under "Recently used"', async () => {
    const onPick = await open();
    await userEvent.click(screen.getAllByRole('button', { name: /grinning face/i })[0]);
    expect(onPick).toHaveBeenCalledWith('😀');
    await userEvent.click(screen.getByRole('tab', { name: 'Recently used' }));
    expect(screen.getByRole('button', { name: 'grinning face' })).toBeInTheDocument();
  });

  it('finds emoji by name or keyword, across all categories', async () => {
    await open();
    await userEvent.type(screen.getByLabelText('Search emoji'), 'pizza');
    expect(await screen.findByRole('button', { name: 'pizza' })).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Search emoji'));
    await userEvent.type(screen.getByLabelText('Search emoji'), 'india');
    expect(await screen.findByRole('button', { name: /flag: india/i })).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Search emoji'));
    await userEvent.type(screen.getByLabelText('Search emoji'), 'zzzzqq');
    expect(await screen.findByText('No emoji found.')).toBeInTheDocument();
  });

  it('applies the chosen skin tone to hands and people', async () => {
    const onPick = await open();
    await userEvent.click(screen.getByRole('tab', { name: 'People & body' }));
    await userEvent.click(screen.getByRole('button', { name: 'Skin tone: Dark' }));
    await userEvent.click(await screen.findByRole('button', { name: /waving hand: dark skin tone/i }));
    expect(onPick).toHaveBeenCalledWith('👋🏿');
  });

  it('includes newer multi-part emoji (families, professions) that a short list never has', async () => {
    await open();
    await userEvent.type(screen.getByLabelText('Search emoji'), 'family');
    expect((await screen.findAllByRole('button', { name: /family/i })).length).toBeGreaterThan(10);
  });
});
