import 'reflect-metadata';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { RegisterNodeDto } from '../../src/modules/nodes/infrastructure/http/dto/register-node.dto';

describe('RegisterNodeDto with the existing HTTP validation settings', () => {
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  const metadata = { type: 'body' as const, metatype: RegisterNodeDto };
  const valid = {
    node_id: 'esp32-lab-01', firmware_version: '1.0.0', ip: '192.168.10.20', logical_segment: 'Laboratorio A',
  };

  it.each(['192.168.10.20', '2001:db8::1'])('accepts a valid registration with IP %s', async (ip) => {
    const data = { ...valid, ip };
    await expect(pipe.transform(data, metadata)).resolves.toEqual(Object.assign(new RegisterNodeDto(), data));
  });

  it.each(['node_id', 'firmware_version', 'ip', 'logical_segment'])('returns 400 when %s is missing', async (field) => {
    const data: Record<string, unknown> = { ...valid };
    delete data[field];
    await expect(pipe.transform(data, metadata)).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([
    { ...valid, node_id: 123 },
    { ...valid, node_id: 'node01\n' },
    { ...valid, firmware_version: ' ' },
    { ...valid, firmware_version: 'v1\n' },
    { ...valid, logical_segment: null },
    { ...valid, logical_segment: 'x'.repeat(101) },
    { ...valid, ip: '999.1.1.1' },
    { ...valid, ip: 'fe80::1%eth0' },
    { ...valid, registered_at: '2020-01-01T00:00:00Z' },
    { ...valid, status: 'ACTIVE' },
    [],
    null,
    {},
  ])('rejects invalid values and fields outside HU-003: %j', async (data) => {
    await expect(pipe.transform(data, metadata)).rejects.toBeInstanceOf(BadRequestException);
  });
});
