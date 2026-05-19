import { expect } from 'chai';
import { hydrateIdentifiers } from '../src/jsonapi.js';
import type { JsonApiDocument } from '../src/types.js';

describe('hydrateIdentifiers', () => {
  it('merges included resources', () => {
    const doc: JsonApiDocument = {
      data: [
        { id: 'a1', type: 'artists' },
        { id: 'a2', type: 'artists' },
      ],
      included: [
        { id: 'a1', type: 'artists', attributes: { name: 'One' } },
        { id: 'a2', type: 'artists', attributes: { name: 'Two' } },
      ],
    };
    const rows = hydrateIdentifiers(doc, doc.included);
    expect(rows).to.have.length(2);
    expect(rows[0]!.attributes?.name).to.equal('One');
  });

  it('keeps primary data attributes when resource is not in included', () => {
    const doc: JsonApiDocument = {
      data: [
        { id: 'pl-1', type: 'playlists', attributes: { name: 'My List' } },
        { id: 'pl-2', type: 'playlists', attributes: { name: 'Other' } },
      ],
    };
    const rows = hydrateIdentifiers(doc, undefined);
    expect(rows[0]!.attributes?.name).to.equal('My List');
    expect(rows[1]!.attributes?.name).to.equal('Other');
  });
});
