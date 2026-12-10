// The two TARs every licence builds on, following Compellio's model (DCAP.Web README, "Data initialization"):
// root asset schema <- asset profile <- records. Each one names the TAR above it in "@context".

// Compellio's root profile asset schema, copied unchanged from that README.
const ROOT_SCHEMA = {
  '@context': {
    '@version': 1.1,
    foaf: 'http://xmlns.com/foaf/0.1/',
    schema: 'http://schema.org/',
    skos: 'http://www.w3.org/2004/02/skos/core#',
    xsd: 'http://www.w3.org/2001/XMLSchema#',
    rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
    organization_key: {
      '@id': 'https://gateway.satp.ietf.org/asset_schema_org_key',
      '@context': {
        public_key: { '@id': 'https://gateway.satp.ietf.org/asset_schema_pub_key', '@type': 'schema:string' },
        issued: { '@id': 'https://gateway.satp.ietf.org/asset_schema_key_issued', '@type': 'schema:string' },
      },
    },
    qualities: { '@id': 'https://gateway.satp.ietf.org/asset_schema_qualities' },
  },
  '@id': 'https://gateway.satp.ietf.org/asset_schema/',
};

const ID = 'https://vula.example/licence';
const term = (name, type = 'schema:string') => ({ '@id': `${ID}/${name}`, '@type': type });

const licenceProfile = (rootId, issuer) => ({
  '@context': [rootId, {
    '@version': 1.1,
    asset_schema: 'https://gateway.satp.ietf.org/asset_schema/',
    ProfessionalLicence: `${ID}/ProfessionalLicence`,
    licenceNumber: term('licenceNumber'),
    holder: { '@id': `${ID}/holder`, '@context': { name: term('holderName'), profession: term('profession') } },
    issuer: { '@id': `${ID}/issuer`, '@context': { name: term('issuerName'), url: term('issuerUrl', 'schema:url') } },
    status: term('status'),
    validFrom: term('validFrom', 'xsd:date'),
    validUntil: term('validUntil', 'xsd:date'),
    event: { '@id': `${ID}/event`, '@context': { type: term('eventType'), date: term('eventDate', 'xsd:date'), note: term('eventNote') } },
  }],
  '@id': ID,
  'schema:title': 'Asset Profile for Professional Licences',
  'schema:description': 'One TAR per licence. Each version carries the status (active, suspended or revoked) and the event that led to it (issued, renewed, suspended, reinstated or revoked).',
  'schema:organization': { 'schema:name': issuer.name, 'schema:url': issuer.url },
  'tar:qualities': { owner_transferability: 'non transferable', network_transferability: 'evm_compatible_network' },
});

module.exports = { ROOT_SCHEMA, licenceProfile };
