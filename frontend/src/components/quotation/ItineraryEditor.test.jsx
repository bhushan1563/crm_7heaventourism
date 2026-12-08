import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const uploads = {}; // the gallery's onChange per day label, kept as an upload in progress would keep it

vi.mock('../LazyRichTextEditor', () => ({ default: ({ value, ariaLabel }) => <textarea aria-label={ariaLabel} value={value} readOnly /> }));
vi.mock('../PhotoGallery', () => ({
  default: ({ label, onChange }) => {
    uploads[label] = uploads[label] || onChange;
    return null;
  }
}));
vi.mock('./FormattedLine', () => ({ default: () => null }));

import ItineraryEditor from './ItineraryEditor';

const days = [
  { dayNumber: 'Day 01', title: 'Arrival', description: 'a', stay: 'Ubud' },
  { dayNumber: 'Day 02', title: 'Temples', description: 'b' },
  { dayNumber: 'Day 03', title: 'Departure', description: 'c', meals: 'Breakfast' }
];

let saved;
const Host = (props) => {
  const [itinerary, setItinerary] = useState(days);
  saved = itinerary;
  return <ItineraryEditor itinerary={itinerary} onChangeItinerary={setItinerary} {...props} />;
};
const titles = () => saved.map((d) => d.title);

afterEach(cleanup);

describe('changing the order of the days', () => {
  it('moves a day to any other day, keeping the day numbers in order and everything of the day with it', () => {
    render(<Host />);
    fireEvent.change(screen.getByLabelText('Move Day 03 to another day'), { target: { value: '0' } });
    expect(titles()).toEqual(['Departure', 'Arrival', 'Temples']);
    expect(saved.map((d) => d.dayNumber)).toEqual(['Day 01', 'Day 02', 'Day 03']);
    expect(saved[0]).toMatchObject({ description: 'c', meals: 'Breakfast' });
    expect(saved[1]).toMatchObject({ description: 'a', stay: 'Ubud' });
    expect(screen.getByLabelText('Description of Day 01').value).toBe('c');
  });

  it('moves a day one step up or down, with nothing to press past either end', () => {
    render(<Host />);
    expect(screen.getByLabelText('Move Day 01 up').disabled).toBe(true);
    expect(screen.getByLabelText('Move Day 03 down').disabled).toBe(true);
    fireEvent.click(screen.getByLabelText('Move Day 01 down'));
    expect(titles()).toEqual(['Temples', 'Arrival', 'Departure']);
    fireEvent.click(screen.getByLabelText('Move Day 02 up'));
    expect(titles()).toEqual(['Arrival', 'Temples', 'Departure']);
  });

  it('puts a photo that finishes uploading after a move on the day it was added to', () => {
    Object.keys(uploads).forEach((k) => delete uploads[k]);
    render(<Host />);
    const finishUpload = uploads['Photos for Day 03'];
    fireEvent.change(screen.getByLabelText('Move Day 03 to another day'), { target: { value: '0' } });
    act(() => finishUpload([{ token: 'p1' }]));
    expect(saved.find((d) => d.title === 'Departure').photos).toEqual([{ token: 'p1' }]);
    expect(titles()).toEqual(['Departure', 'Arrival', 'Temples']);
  });

  it('offers no moving when the page is read only', () => {
    render(<Host readOnly />);
    expect(screen.queryByLabelText('Move Day 01 down')).toBeNull();
    expect(screen.queryByLabelText('Move Day 01 to another day')).toBeNull();
  });
});
