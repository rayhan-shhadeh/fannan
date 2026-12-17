# FANNAN design tokens

`tokens.json` is the portable source for web and mobile foundations. The
TypeScript export in `src/index.ts` is used by the web app today; the future
Expo app should consume the same JSON values through its own platform adapter.

Keep token names and values aligned with the approved brand and accessibility
guidelines. Do not place feature or business logic in this package.
