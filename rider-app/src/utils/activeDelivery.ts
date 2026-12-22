/** The server names the pickup place `restaurant`; the screens and maps read `outlet`. Either name is accepted. */
export function withPickupOutlet<T extends object>(delivery: T): T {
  const { outlet, restaurant } = delivery as { outlet?: unknown; restaurant?: unknown };
  return outlet || !restaurant ? delivery : { ...delivery, outlet: restaurant };
}
