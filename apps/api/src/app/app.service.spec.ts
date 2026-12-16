// nexxo-fp: f05a4ced
import { ValidationPipe } from '@nestjs/common';

describe('API validation defaults', () => {
  it('can be configured with whitelist and strict unknown-field rejection', () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    });
    expect(pipe).toBeInstanceOf(ValidationPipe);
  });
});
