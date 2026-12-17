// nexxo-fp: 7f3fd9a0
import { Test } from '@nestjs/testing';
import { AppController } from './app.controller';

describe('AppController', () => {
  it('returns the API root message', async () => {
    const module = await Test.createTestingModule({
      controllers: [AppController],
    }).compile();

    expect(module.get(AppController).getRoot()).toEqual({ message: 'Nexxo API is ready' });
  });
});
