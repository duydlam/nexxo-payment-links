// nexxo-fp: 7f3fd9a0
import { Test } from '@nestjs/testing';
import { HealthController } from '../health/health.controller';

describe('HealthController', () => {
  it('reports the API as ready', async () => {
    const module = await Test.createTestingModule({
      controllers: [HealthController],
    }).compile();

    expect(module.get(HealthController).getHealth()).toEqual({
      status: 'ok',
      service: 'api',
    });
  });
});
