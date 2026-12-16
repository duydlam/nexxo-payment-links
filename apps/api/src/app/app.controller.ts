// nexxo-fp: e374b102
import { Controller, Get } from '@nestjs/common';

@Controller()
export class AppController {
  @Get()
  getRoot(): { message: string } {
    return { message: 'Nexxo API is ready' };
  }
}
