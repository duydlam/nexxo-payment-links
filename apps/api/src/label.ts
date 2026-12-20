// nexxo-fp: 040900eb
import { ValidateBy } from 'class-validator';

// Match PostgreSQL varchar, including presentation selectors that @MaxLength ignores.
export function Label(limit: number) {
  return ValidateBy({
    name: 'label',
    validator: {
      validate: (value: unknown) =>
        typeof value === 'string' &&
        !!value.trim() &&
        !value.includes('\0') &&
        !/\p{Cs}/u.test(value) &&
        Array.from(value).length <= limit,
      defaultMessage: () => `$property must contain text within ${limit} characters`,
    },
  });
}
