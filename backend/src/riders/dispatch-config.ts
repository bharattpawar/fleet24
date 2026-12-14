/**
 * Explicit local-testing relaxation for dispatch. When on, a rider's location may be old and far
 * from the restaurant, and a silent rider is not taken off a delivery, so one developer with a
 * single emulator can walk through an order. It never relaxes who may be assigned again: a rider
 * released from an order stays excluded from it in every environment.
 *
 * Honoured only with NODE_ENV=development AND DEV_RELAXED_DISPATCH=true. Production refuses to
 * start with the flag set (see env.validation.ts), and staging runs as production.
 */
export function isDispatchRelaxed(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === 'development' && env.DEV_RELAXED_DISPATCH === 'true';
}
