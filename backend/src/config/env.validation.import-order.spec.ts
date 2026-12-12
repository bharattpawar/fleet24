// Deliberately imports nothing else first: main.ts loads env.validation before @nestjs/core, so
// the module must register its own decorator metadata or PORT="4000" from the host fails to parse.
import { validate } from './env.validation';

it('parses numeric settings from strings even when imported before Nest', () => {
  const config = validate({ DATABASE_URL: 'postgresql://localhost:5432/a', NODE_ENV: 'development', PORT: '4912', DB_POOL_MAX: '7' });
  expect(config.PORT).toBe(4912);
  expect(config.DB_POOL_MAX).toBe(7);
});
