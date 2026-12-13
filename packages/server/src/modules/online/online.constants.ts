/**
 * The dish that carries the delivery fee onto the bill. The dish itself is
 * active (kitchen dispatch requires it) but lives in an inactive category, so
 * it never appears on the till, the guest menu or the online page. Kitchen
 * tickets leave it out: there is nothing to cook.
 */
export const ONLINE_FEE_CATEGORY = 'Online charges';
export const ONLINE_FEE_ITEM = 'Delivery charge';
