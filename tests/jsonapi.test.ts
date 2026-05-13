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
});
