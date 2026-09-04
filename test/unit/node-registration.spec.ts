import { InvalidNodeRegistrationError, validateNodeRegistration } from '../../src/modules/nodes/domain/node-registration';

describe('node registration domain rules', () => {
  const valid = {
    nodeId: 'esp32-lab-01', firmwareVersion: '1.0.0-rc.1', ip: '192.168.10.20', logicalSegment: 'Laboratorio A',
  };

  it.each(['192.168.10.20', '2001:db8::1', '::ffff:192.168.10.20'])('accepts a host IP: %s', (ip) => {
    expect(() => validateNodeRegistration({ ...valid, ip })).not.toThrow();
  });

  it('accepts maximum field lengths and preserves the exact case-sensitive identity', () => {
    const data = { ...valid, nodeId: 'A'.repeat(50), firmwareVersion: 'v'.repeat(50), logicalSegment: 's'.repeat(100) };
    const original = { ...data };
    expect(() => validateNodeRegistration(data)).not.toThrow();
    expect(data).toEqual(original);
  });

  const invalid: Array<[string, unknown]> = [
    ['missing payload', undefined],
    ['null payload', null],
    ['array payload', []],
    ['non-object payload', 'node'],
    ['missing node_id', { ...valid, nodeId: undefined }],
    ['empty node_id', { ...valid, nodeId: '' }],
    ['non-string node_id', { ...valid, nodeId: 123 }],
    ['oversized node_id', { ...valid, nodeId: 'x'.repeat(51) }],
    ['whitespace in node_id', { ...valid, nodeId: 'node 01' }],
    ['trailing newline in node_id', { ...valid, nodeId: 'node01\n' }],
    ['missing firmware', { ...valid, firmwareVersion: undefined }],
    ['blank firmware', { ...valid, firmwareVersion: '  ' }],
    ['oversized firmware', { ...valid, firmwareVersion: 'x'.repeat(51) }],
    ['control character in firmware', { ...valid, firmwareVersion: 'v1\u0000' }],
    ['trailing newline in firmware', { ...valid, firmwareVersion: 'v1\n' }],
    ['missing IP', { ...valid, ip: undefined }],
    ['malformed IPv4', { ...valid, ip: '256.0.0.1' }],
    ['malformed IPv6', { ...valid, ip: '2001:::1' }],
    ['IP subnet', { ...valid, ip: '192.168.1.0/24' }],
    ['scoped IPv6', { ...valid, ip: 'fe80::1%eth0' }],
    ['hostname', { ...valid, ip: 'esp32.local' }],
    ['missing segment', { ...valid, logicalSegment: undefined }],
    ['blank segment', { ...valid, logicalSegment: '\t ' }],
    ['oversized segment', { ...valid, logicalSegment: 'x'.repeat(101) }],
    ['control character in segment', { ...valid, logicalSegment: 'Lab\nA' }],
  ];

  it.each(invalid)('rejects %s', (_description, data) => {
    expect(() => validateNodeRegistration(data)).toThrow(InvalidNodeRegistrationError);
  });
});
