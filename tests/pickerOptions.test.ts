import { expect } from 'chai';
import { formatArtistOption } from '../src/pickerOptions.js';

describe('formatArtistOption', () => {
  it('includes popularity and two preview titles', () => {
    const s = formatArtistOption(
      { id: '1', name: 'Radiohead', popularity: 0.812 },
      [
        { id: 't1', title: 'Creep' },
        { id: 't2', title: 'Karma Police' },
        { id: 't3', title: 'Paranoid Android' },
      ],
    );
    expect(s).to.include('Radiohead');
    expect(s).to.include('81%');
    expect(s).to.include('Creep');
    expect(s).to.include('Karma Police');
    expect(s).to.not.include('Paranoid');
  });

  it('handles missing previews', () => {
    const s = formatArtistOption({ id: '1', name: 'X' }, []);
    expect(s).to.include('no preview tracks');
  });
});
